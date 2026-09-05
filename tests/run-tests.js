'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'golden-dice.html'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const ciSource = fs.readFileSync(path.join(root, '.gitlab-ci.yml'), 'utf8');
const verifyGuide = fs.readFileSync(path.join(root, '.claude/skills/verify/SKILL.md'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));

class FakeElement {
    constructor(tagName = 'div') {
        this.tagName = tagName.toUpperCase();
        this.children = [];
        this.attributes = {};
        this.dataset = {};
        this.style = {};
        this.className = '';
        this.textContent = '';
        this._innerHTML = '';
        this.listeners = {};
    }

    appendChild(child) {
        if (child.parentNode && child.parentNode !== this &&
            typeof child.parentNode.removeChild === 'function') {
            child.parentNode.removeChild(child);
        }
        this.children.push(child);
        child.parentNode = this;
        return child;
    }

    insertBefore(child, reference) {
        if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
            child.parentNode.removeChild(child);
        }
        const index = this.children.indexOf(reference);
        this.children.splice(index < 0 ? this.children.length : index, 0, child);
        child.parentNode = this;
        return child;
    }

    removeChild(child) {
        const index = this.children.indexOf(child);
        if (index >= 0) this.children.splice(index, 1);
        child.parentNode = null;
        return child;
    }

    focus() {
        this.focused = true;
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name.startsWith('data-')) {
            const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
            this.dataset[key] = String(value);
        }
    }

    getAttribute(name) {
        return this.attributes[name] ?? null;
    }

    addEventListener(type, listener) {
        (this.listeners[type] ||= []).push(listener);
    }

    dispatch(type, event = {}) {
        for (const listener of this.listeners[type] || []) listener(event);
    }

    set innerHTML(value) {
        this._innerHTML = String(value);
        if (value === '') this.children = [];
    }

    get innerHTML() {
        return this._innerHTML;
    }
}

function section(source, startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0, `Missing marker: ${startMarker}`);
    assert.ok(end > start, `Missing marker: ${endMarker}`);
    return source.slice(start, end);
}

// Estrazione a delimitatori bilanciati: parte dalla FINE del marker (es.
// 'function rollSpellPreset(') e restituisce il blocco fino alla parentesi/
// graffa corrispondente, ignorando stringhe, template literal, escape e
// commenti. Rispetto a section() con due marker non dipende più dai commenti
// in prosa come fine sezione (riformularli rompeva la suite) e non ingloba
// più per sbaglio le funzioni vicine.
function extractBalanced(source, startMarker) {
    const start = source.indexOf(startMarker);
    assert.ok(start >= 0, `Missing marker: ${startMarker}`);
    const openers = { '(': ')', '[': ']', '{': '}' };
    const stack = [];
    let root = null;
    let i = start + startMarker.length;
    while (i < source.length) {
        const ch = source[i];
        const next = source[i + 1];
        if (ch === '\\') { i += 2; continue; }
        if (ch === '/' && next === '/') {
            const newline = source.indexOf('\n', i);
            if (newline < 0) break;
            i = newline + 1;
            continue;
        }
        if (ch === '/' && next === '*') {
            const end = source.indexOf('*/', i);
            if (end < 0) break;
            i = end + 2;
            continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
            i += 1;
            while (i < source.length && source[i] !== ch) {
                if (source[i] === '\\') i += 1;
                i += 1;
            }
            i += 1;
            continue;
        }
        if (openers[ch]) {
            stack.push(openers[ch]);
            root = root || openers[ch];
        } else if (ch === ')' || ch === ']' || ch === '}') {
            if (stack.length === 0) {
                // Delimitatore orfano prima dell'apertura del blocco (es. la
                // ')' che chiude la firma, già inclusa nel marker): si ignora.
                i += 1;
                continue;
            }
            assert.equal(ch, stack.pop(), `Unbalanced '${ch}' in: ${startMarker}`);
            if (stack.length === 0) return source.slice(start, i + 1);
        }
        i += 1;
    }
    assert.fail(`Unbalanced block in: ${startMarker}`);
}

// Concatenazione di estrazioni bilanciate, una per intestazione.
function functionsOf(source, ...headers) {
    return headers.map(header => extractBalanced(source, header)).join('\n');
}

// Context vm condiviso per i test di reroll: le stub rollDice/rollFormulaDice
// riproducono la semantica delle primitive reali: consumano pendingSpellCast
// e congelano spell, slot e scelta speciale dentro lastRoll.
function createRerollContext(overrides = {}) {
    const context = {
        isRolling: false,
        currentQty: 1,
        globalModifier: 0,
        pendingSpellCast: null,
        lastRoll: null,
        calls: [],
        lastCall: null,
        getModifier: () => context.globalModifier,
        closeActiveModal() {},
        rollD20Pair() {},
        rollDice(sides, qtyOverride, modOverride, effect) {
            const spellCast = context.pendingSpellCast;
            context.pendingSpellCast = null;
            const qty = qtyOverride !== undefined ? qtyOverride : context.currentQty;
            const mod = modOverride !== undefined ? modOverride : context.getModifier();
            context.lastCall = { sides, qtyOverride, modOverride, effect };
            context.calls.push({ fn: 'rollDice', sides, qty, mod, effect: effect || '' });
            context.lastRoll = spellCast
                ? { kind: 'spell', ...spellCast, effect: effect || '' }
                : {
                    kind: 'dice', sides, qty, mod,
                    qtyIsGlobal: qtyOverride === undefined,
                    modIsGlobal: modOverride === undefined,
                    effect: effect || ''
                };
        },
        rollFormulaDice(terms, modOverride, effect) {
            const spellCast = context.pendingSpellCast;
            context.pendingSpellCast = null;
            const normalized = terms.map(term => ({ qty: term.qty, sides: term.sides }));
            const mod = modOverride !== undefined ? modOverride : context.getModifier();
            context.lastCall = { terms: normalized, modOverride, effect };
            context.calls.push({ fn: 'rollFormulaDice', terms: normalized, mod, effect: effect || '' });
            context.lastRoll = spellCast
                ? { kind: 'spell', ...spellCast, effect: effect || '' }
                : {
                    kind: 'formula',
                    terms: normalized,
                    mod,
                    modIsGlobal: modOverride === undefined,
                    effect: effect || ''
                };
        }
    };
    return Object.assign(context, overrides);
}

function testSyntaxAndMetadata() {
    const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
    assert.ok(scripts.length > 0);
    scripts.forEach(match => new Function(match[1]));
    new vm.Script(serviceWorkerSource);
    assert.equal(manifest.lang, 'en');
    assert.match(manifest.description, /dice roller/i);
    const revision = serviceWorkerSource.match(/const APP_SHELL_REVISION = 'sha256-([a-f0-9]{16})';/);
    assert.ok(revision, 'service worker must embed the application-shell digest');
    const shellFiles = [
        'index.html',
        'golden-dice.html',
        'manifest.webmanifest',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/apple-touch-icon.png',
        'fonts/medievalsharp-latin.woff2',
        'fonts/cinzel-latin.woff2'
    ];
    const digest = crypto.createHash('sha256');
    for (const file of shellFiles) {
        digest.update(file);
        digest.update('\0');
        digest.update(fs.readFileSync(path.join(root, file)));
        digest.update('\0');
    }
    assert.equal(revision[1], digest.digest('hex').slice(0, 16));
}

function testSpellDataAndScaling() {
    const source = section(html, 'const SPELLS = [', 'function renderSpellPresets()');
    const context = { document: { querySelectorAll: () => [] } };
    vm.createContext(context);
    vm.runInContext(`${source}
        this.spellApi = {
            spells: SPELLS,
            terms: getSpellTerms,
            modifier: getSpellModifier,
            formula: formatSpellFormula,
            normalize: normalizeSpellCastOptions,
            hasUpcast: hasSpellDiceUpcast
        };`, context);

    const api = context.spellApi;
    const byId = id => api.spells.find(spell => spell.id === id);
    const cast = (slotLevel, upcastDamageType = 'fire') => ({ slotLevel, upcastDamageType });
    assert.equal(new Set(api.spells.map(spell => spell.id)).size, api.spells.length);
    assert.equal(byId('blight').sides, 8);
    assert.equal(byId('blight').qty, 8);

    // Nessun livello personaggio: anche opzioni estranee non scalano i trucchetti.
    assert.equal(api.formula(byId('fireBolt')), '1d10');
    assert.equal(api.formula(byId('fireBolt'), cast(9)), '1d10');
    assert.equal(api.formula(byId('eldritchBlast'), cast(9)), '1d10');

    // Lo slot è assoluto, non un +N globale.
    assert.equal(api.formula(byId('magicMissile'), cast(2)), '4d4+4');
    assert.equal(api.formula(byId('acidArrow'), cast(3)), '5d4 + 3d4');
    assert.equal(api.formula(byId('scorchingRay'), cast(3)), '2d6 + 2d6 + 2d6 + 2d6');
    assert.deepEqual(
        Array.from(api.terms(byId('acidArrow'), cast(3)), term => term.labelKey),
        ['termAcidImpact', 'termAcidLater']
    );
    assert.deepEqual(
        Array.from(api.terms(byId('scorchingRay'), cast(3)), term =>
            `${term.labelKey}:${term.labelArgs && term.labelArgs[0]}`),
        ['termFireRay:1', 'termFireRay:2', 'termFireRay:3', 'termFireRay:4']
    );
    assert.deepEqual(
        Array.from(api.terms(byId('flameStrike'), cast(6, 'fire')), term => term.qty),
        [5, 4]
    );
    assert.deepEqual(
        Array.from(api.terms(byId('flameStrike'), cast(6, 'radiant')), term => term.qty),
        [4, 5]
    );
    assert.deepEqual(
        Array.from(api.terms(byId('flameStrike'), cast(6, 'radiant')), term => term.labelKey),
        ['termFire', 'termRadiant']
    );
    assert.equal(api.formula(byId('spiritualWeapon'), cast(2)), '1d8+mod');
    assert.equal(api.formula(byId('spiritualWeapon'), cast(3)), '1d8+mod');
    assert.equal(api.formula(byId('spiritualWeapon'), cast(4)), '2d8+mod');
    assert.equal(api.formula(byId('blight'), cast(9)), '13d8');

    // Valori corrotti o fuori range vengono riportati tra base e 9°.
    assert.equal(api.normalize(byId('fireball'), cast(1)).slotLevel, 3);
    assert.equal(api.normalize(byId('fireball'), cast(20)).slotLevel, 9);
    assert.equal(api.hasUpcast(byId('fireball')), true);
    assert.equal(api.hasUpcast(byId('chainLightning')), false);

    for (const spell of api.spells.filter(spell => Array.isArray(spell.terms))) {
        assert.ok(spell.terms.every(term => term.labelKey), `${spell.id} has an unlabeled term`);
    }

    for (let slotLevel = 0; slotLevel <= 10; slotLevel++) {
        for (const spell of api.spells) {
            const terms = api.terms(spell, cast(slotLevel));
            assert.ok(terms.length > 0, spell.id);
            terms.forEach(term => {
                assert.ok(Number.isInteger(term.qty) && term.qty > 0, spell.id);
                assert.ok([4, 6, 8, 10, 12, 20, 100].includes(term.sides), spell.id);
            });
            assert.doesNotMatch(api.formula(spell, cast(slotLevel)), /NaN|undefined/, spell.id);
        }
    }

    assert.doesNotMatch(html, /id="characterLevel"|currentCharacterLevel|getCantripMultiplier/);
    assert.doesNotMatch(html, /id="slotIncrease"|currentSlotIncrease/);
}

function testSpellCastConfigurator() {
    const configurator = new FakeElement('section');
    configurator.hidden = true;
    configurator.scrollIntoView = () => { configurator.scrolled = true; };
    const magicPanel = new FakeElement('div');
    const spellList = new FakeElement('div');
    magicPanel.appendChild(configurator);
    magicPanel.appendChild(spellList);

    const elements = {
        spellCastConfigurator: configurator,
        spellCastSlot: new FakeElement('select'),
        spellCastDamageType: new FakeElement('select'),
        spellCastDamageControl: new FakeElement('label'),
        spellCastFormula: new FakeElement('strong'),
        spellCastIcon: new FakeElement('span'),
        spellCastTitle: new FakeElement('h3'),
        spellCastCancel: new FakeElement('button'),
        spellCastRoll: new FakeElement('button'),
        overlayMagiaPanel: spellList
    };
    elements.spellCastDamageControl.hidden = true;
    const overlay = { id: 'overlayMagia' };
    const trigger = new FakeElement('button');
    trigger.closest = () => overlay;
    const rolled = [];
    let modalCloses = 0;
    const context = {
        isRolling: false,
        document: {
            activeElement: trigger,
            createElement: tagName => new FakeElement(tagName),
            getElementById: id => elements[id] || null,
            querySelector: selector => selector === '.preset-overlay.open' ? overlay : null,
            querySelectorAll: () => [],
            contains: () => true
        },
        t(key, ...args) {
            if (key === 'spellSlotOptionBase') return `level ${args[0]} base`;
            if (key === 'spellSlotOption') return `level ${args[0]}`;
            if (key === 'spellCardSlot') return `slot ${args[0]} · ${args[1]}`;
            return key;
        },
        formatDiceTerms(terms) {
            return terms.map(term => `${term.qty}d${term.sides}${term.labelKey ? ` ${term.labelKey}` : ''}`).join(' + ');
        },
        closeActiveModal() { modalCloses += 1; },
        rollSpellPreset(spellId, options) { rolled.push({ spellId, options }); }
    };
    vm.createContext(context);
    const source = section(html, 'const SPELLS = [', 'function renderSpellPresets()');
    assert.doesNotMatch(source, /localStorage/, 'spell cast state must remain session-only');
    vm.runInContext(`${source}
        setupSpellCastConfigurator();
        this.api = {
            open: openSpellCastConfigurator,
            cardFormula(id) {
                return formatSpellCardFormula(SPELLS.find(spell => spell.id === id));
            }
        };`, context);

    assert.equal(context.api.open('fireball', trigger), true);
    assert.equal(configurator.hidden, false);
    assert.equal(configurator.scrolled, true);
    assert.equal(elements.spellCastSlot.focused, true);
    assert.equal(elements.spellCastSlot.children.length, 7);
    assert.equal(elements.spellCastSlot.children[0].value, '3');
    assert.equal(elements.spellCastSlot.children[6].value, '9');
    assert.equal(elements.spellCastSlot.value, '3');
    assert.equal(elements.spellCastFormula.textContent, '8d6');
    assert.equal(elements.spellCastDamageControl.hidden, true);
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');

    elements.spellCastSlot.value = '6';
    elements.spellCastSlot.dispatch('change');
    assert.equal(elements.spellCastFormula.textContent, '11d6');
    elements.spellCastCancel.dispatch('click');
    assert.equal(configurator.hidden, true);
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');

    // Annulla non effettua il commit: la riapertura riparte dal livello base.
    context.api.open('fireball', trigger);
    assert.equal(elements.spellCastSlot.value, '3');
    elements.spellCastSlot.value = '6';
    elements.spellCastSlot.dispatch('change');
    elements.spellCastRoll.dispatch('click');
    assert.equal(modalCloses, 1);
    assert.equal(rolled[0].spellId, 'fireball');
    assert.equal(rolled[0].options.slotLevel, 6);
    assert.equal(context.api.cardFormula('fireball'), 'slot 6 · 11d6');

    // La scelta confermata resta in memoria per la sessione.
    context.api.open('fireball', trigger);
    assert.equal(elements.spellCastSlot.value, '6');

    // Tutti gli slot legali restano disponibili anche tra due step effettivi.
    context.api.open('spiritualWeapon', trigger);
    assert.equal(elements.spellCastSlot.children.length, 8);
    elements.spellCastSlot.value = '3';
    elements.spellCastSlot.dispatch('change');
    assert.equal(elements.spellCastFormula.textContent, '1d8+mod');

    // La scelta speciale compare solo quando Colpo Infuocato è upcastato.
    context.api.open('flameStrike', trigger);
    elements.spellCastSlot.value = '6';
    elements.spellCastSlot.dispatch('change');
    assert.equal(elements.spellCastDamageControl.hidden, false);
    elements.spellCastDamageType.value = 'radiant';
    elements.spellCastDamageType.dispatch('change');
    assert.equal(
        elements.spellCastFormula.textContent,
        '4d6 termFire + 5d6 termRadiant'
    );

    assert.equal(context.api.open('chainLightning', trigger), false);
}

function testWeaponsAndTotals() {
    const weaponSource = section(html, 'const WEAPONS = [', 'function renderWeaponPresets()');
    const weaponContext = {};
    vm.createContext(weaponContext);
    vm.runInContext(`${weaponSource}
        this.weaponApi = { weapons: WEAPONS, formula: formatWeaponFormula };`, weaponContext);
    const longsword = weaponContext.weaponApi.weapons.find(weapon => weapon.id === 'longsword');
    assert.equal(
        new Set(weaponContext.weaponApi.weapons.map(weapon => weapon.id)).size,
        weaponContext.weaponApi.weapons.length
    );
    assert.equal(longsword.versatileSides, 10);
    assert.equal(weaponContext.weaponApi.formula(longsword, false), '1d8+mod');
    assert.equal(weaponContext.weaponApi.formula(longsword, true), '1d10+mod');

    const totalSource = functionsOf(
        html,
        'function calculateTotal(',
        'function formatSignedModifier(',
        'function randomDie('
    );
    const totalContext = {
        crypto: {
            getRandomValues(buffer) {
                buffer[0] = 19;
                return buffer;
            }
        }
    };
    vm.createContext(totalContext);
    vm.runInContext(`${totalSource}
        this.totalApi = { calculateTotal, formatSignedModifier, randomDie };`, totalContext);
    assert.equal(totalContext.totalApi.calculateTotal(1, -5, false), -4);
    assert.equal(totalContext.totalApi.calculateTotal(1, -5, true), 0);
    assert.equal(totalContext.totalApi.formatSignedModifier(-3), '-3');
    assert.equal(totalContext.totalApi.formatSignedModifier(3), '+3');
    assert.equal(totalContext.totalApi.randomDie(20), 20);
}

function testPresetRendering() {
    function createDocument(panelId) {
        const panel = new FakeElement('div');
        return {
            panel,
            document: {
                createElement: tagName => new FakeElement(tagName),
                getElementById: id => id === panelId ? panel : null,
                querySelectorAll: () => []
            }
        };
    }

    const spellDom = createDocument('overlayMagiaPanel');
    const spellContext = {
        document: spellDom.document,
        t: key => `[${key}]`,
        rollSpellPreset() {}
    };
    vm.createContext(spellContext);
    const spellSource = section(
        html,
        'const SPELLS = [',
        'function normalizeSearchText('
    );
    vm.runInContext(`${spellSource}
        renderSpellPresets();
        this.expectedCardCount = SPELLS.length;`, spellContext);
    const spellCards = spellDom.panel.children
        .filter(element => element.className === 'preset-grid')
        .flatMap(grid => grid.children);
    assert.equal(spellCards.length, spellContext.expectedCardCount);
    assert.ok(spellCards.length > 0);
    assert.ok(spellCards.every(card => card.dataset.presetKind === 'spell'));

    const weaponDom = createDocument('overlayArmiPanel');
    const weaponContext = {
        document: weaponDom.document,
        t: (key, value) => value === undefined ? `[${key}]` : `[${key}:${value}]`,
        rollWeaponPreset() {}
    };
    vm.createContext(weaponContext);
    const cardBuilderSource = section(
        html,
        'function buildPresetCard(config)',
        'function renderSpellPresets()'
    );
    const weaponRenderSource = section(
        html,
        'const WEAPONS = [',
        'function setupWeaponSearch('
    );
    vm.runInContext(`${cardBuilderSource}
        ${weaponRenderSource}
        renderWeaponPresets();
        this.expectedCardCount = WEAPONS.length;`, weaponContext);
    const weaponCards = weaponDom.panel.children
        .filter(element => element.className === 'preset-grid')
        .flatMap(grid => grid.children);
    assert.equal(weaponCards.length, weaponContext.expectedCardCount);
    assert.ok(weaponCards.length > 0);
    assert.ok(weaponCards.every(card => card.dataset.presetKind === 'weapon'));

    const favoritesPanel = new FakeElement('div');
    const favoritesEmpty = new FakeElement('div');
    let activeTab = 'spells';
    const favoriteSpells = [
        { id: 'alpha', icon: '✨' },
        { id: 'beta', icon: '🔥' }
    ];
    const favoriteWeapons = [
        { id: 'club', icon: '🪵' },
        { id: 'spear', icon: '🔱' }
    ];
    let favoriteSyncs = 0;
    const favoriteContext = {
        document: {
            createElement: tagName => new FakeElement(tagName),
            getElementById(id) {
                if (id === 'overlayFavoritesPanel') return favoritesPanel;
                if (id === 'favoritesEmpty') return favoritesEmpty;
                return null;
            },
            querySelector: selector => selector.includes('.is-active') ? {
                getAttribute: () => activeTab
            } : null,
            querySelectorAll: () => []
        },
        favorites: {
            spells: new Set(favoriteSpells.map(item => item.id)),
            weapons: new Set(favoriteWeapons.map(item => item.id))
        },
        SPELLS: favoriteSpells,
        WEAPONS: favoriteWeapons,
        t: key => key,
        formatSpellCardFormula: () => '1d6',
        hasSpellDiceUpcast: () => false,
        selectSpellPreset() {},
        buildPresetCard: config => ({ config }),
        buildWeaponPresetCard: weapon => ({ weapon }),
        applyI18n() {},
        updateFavoriteUI() { favoriteSyncs += 1; }
    };
    vm.createContext(favoriteContext);
    const favoritesSource = section(
        html,
        'function renderFavoritesPanel()',
        'function setupFavTabs('
    );
    vm.runInContext(`${favoritesSource}
        this.renderFavorites = renderFavoritesPanel;`, favoriteContext);
    favoriteContext.renderFavorites();
    assert.equal(favoritesPanel.children[0].children.length, favoriteSpells.length);
    activeTab = 'weapons';
    favoriteContext.renderFavorites();
    assert.equal(favoritesPanel.children[0].children.length, favoriteWeapons.length);
    favoriteContext.favorites.weapons.clear();
    favoriteContext.renderFavorites();
    assert.equal(favoritesPanel.children.length, 0);
    assert.equal(favoritesEmpty.textContent, 'favEmptyWeapons');
    assert.equal(favoriteSyncs, 1, 'emptying a tab must also synchronize catalog stars');
}

function testModalCloseNavigation() {
    const handlers = {};
    const overlays = new Map();
    let focused = null;
    let backCalls = 0;
    const trigger = { focus() { focused = this; } };
    for (const id of ['overlayMagia', 'overlayArmi', 'overlayFavorites', 'overlayQty', 'overlaySettings']) {
        const classes = new Set();
        overlays.set(id, {
            id,
            classList: {
                add: name => classes.add(name),
                remove: name => classes.delete(name),
                contains: name => classes.has(name)
            },
            setAttribute() {},
            querySelectorAll: () => [],
            querySelector: () => null
        });
    }
    const history = {
        state: null,
        pushState(state) { this.state = state; },
        replaceState(state) { this.state = state; },
        back() { backCalls += 1; }
    };
    const context = {
        history,
        document: {
            activeElement: trigger,
            getElementById: id => overlays.get(id),
            querySelector: () => [...overlays.values()].find(el => el.classList.contains('open')) || null,
            contains: () => true
        },
        window: {
            location: { href: 'https://example.test/golden-dice.html' },
            addEventListener(type, callback) { handlers[type] = callback; }
        },
        closeSpellCastConfigurator() {},
        setTimeout: callback => callback(),
        renderFavoritesPanel() {},
        presetSearchAppliers: new Map()
    };
    vm.createContext(context);
    vm.runInContext(section(html, 'const MODAL_OVERLAY_IDS = [', 'function toggleSettings()'), context);
    vm.runInContext("openModal('overlayMagia'); closeModal('overlayMagia'); closeActiveModal();", context);
    assert.equal(backCalls, 1, 'two close requests before popstate must consume only one history entry');
    vm.runInContext("openModal('overlayArmi');", context);
    assert.equal(history.state.goldenDiceModal, 'overlayMagia', 'a pending Back must not overwrite another modal state');
    history.state = null;
    handlers.popstate({ state: null });
    assert.equal(overlays.get('overlayMagia').classList.contains('open'), false);
    assert.equal(focused, trigger);
    vm.runInContext("openModal('overlayArmi'); closeActiveModal();", context);
    assert.equal(backCalls, 2, 'popstate must release the close lock');
}

function testRerollProvenance() {
    const source = functionsOf(html, 'function rerollOrInitial(');
    const context = createRerollContext({
        currentQty: 2,
        globalModifier: 1,
        lastRoll: {
            kind: 'dice', sides: 8, qty: 2, mod: 1,
            qtyIsGlobal: true, modIsGlobal: true, effect: ''
        }
    });
    context.rollSpellPreset = (spellId, castOptions) => {
        context.calls.push({ fn: 'rollSpellPreset', spellId, castOptions });
    };
    vm.createContext(context);
    vm.runInContext(`${source}; rerollOrInitial();`, context);
    context.currentQty = 5;
    context.globalModifier = 7;
    vm.runInContext('rerollOrInitial();', context);
    assert.equal(context.calls.length, 2);
    assert.equal(context.lastCall.qtyOverride, undefined);
    assert.equal(context.lastCall.modOverride, undefined);
    assert.equal(context.lastRoll.qty, 5);
    assert.equal(context.lastRoll.mod, 7);

    // kind='spell': slot e scelta speciale sono quelli congelati nel tiro.
    context.lastRoll = {
        kind: 'spell', spellId: 'flameStrike', slotLevel: 7,
        upcastDamageType: 'radiant', effect: 'fire'
    };
    vm.runInContext('rerollOrInitial();', context);
    assert.equal(context.calls[2].fn, 'rollSpellPreset');
    assert.equal(context.calls[2].spellId, 'flameStrike');
    assert.equal(context.calls[2].castOptions.slotLevel, 7);
    assert.equal(context.calls[2].castOptions.upcastDamageType, 'radiant');

    context.lastRoll = null;
    context.currentQty = 12;
    vm.runInContext('rerollOrInitial();', context);
    assert.equal(context.calls[3].fn, 'rollDice');
    assert.equal(context.calls[3].sides, 20);
    assert.equal(context.lastCall.qtyOverride, 1);
}

// Il reroll conserva la configurazione del tiro, senza dipendere dallo slot
// successivamente ricordato dalla card.
function testSpellRerollUsesFrozenCast() {
    const spellsSource = section(html, 'const SPELLS = [', 'function renderSpellPresets()');
    const presetSource = functionsOf(html, 'function rollSpellPreset(');
    const rerollSource = functionsOf(html, 'function rerollOrInitial(');
    const context = createRerollContext();
    vm.createContext(context);
    vm.runInContext(`${spellsSource}
        ${presetSource}
        ${rerollSource}
        this.api = {
            rollSpell: rollSpellPreset,
            reroll: rerollOrInitial,
            remember(id, options) {
                const spell = SPELLS.find(entry => entry.id === id);
                rememberSpellCast(spell, options);
            },
            spell: id => SPELLS.find(entry => entry.id === id)
        };`, context);
    const api = context.api;

    // Un trucchetto resta alla formula base e registra l'assenza di slot.
    api.rollSpell('fireBolt', { slotLevel: 9 });
    assert.equal(context.calls[0].fn, 'rollDice');
    assert.equal(context.calls[0].sides, 10);
    assert.equal(context.calls[0].qty, 1);
    assert.equal(context.calls[0].mod, 0);
    assert.equal(context.calls[0].effect, 'fire');
    assert.equal(context.lastRoll.slotLevel, 0);
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 1, 'cantrip reroll stays at the base formula');

    // Il reroll usa lo slot del tiro, non quello ricordato dopo.
    context.calls.length = 0;
    api.rollSpell('fireball', { slotLevel: 6 });
    assert.equal(context.calls.length, 1);
    assert.equal(context.lastRoll.kind, 'spell');
    assert.equal(context.lastRoll.spellId, 'fireball');
    assert.equal(context.lastRoll.slotLevel, 6);
    assert.equal(context.calls[0].qty, 11);
    api.remember('fireball', { slotLevel: 9 });
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 11, 'reroll must keep the frozen slot');
    assert.equal(context.lastRoll.slotLevel, 6);

    // Le formule multi-termine vengono ricostruite dallo slot congelato.
    context.calls.length = 0;
    api.rollSpell('scorchingRay', { slotLevel: 5 });
    assert.equal(context.lastRoll.spellId, 'scorchingRay');
    assert.equal(context.calls[0].terms.length, 6);
    api.remember('scorchingRay', { slotLevel: 9 });
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].terms.length, 6, 'reroll must keep the frozen ray count');

    // Anche la scelta speciale di Colpo Infuocato è parte del tiro.
    context.calls.length = 0;
    api.rollSpell('flameStrike', { slotLevel: 7, upcastDamageType: 'radiant' });
    assert.deepEqual(Array.from(context.calls[0].terms, term => term.qty), [4, 6]);
    assert.equal(context.lastRoll.upcastDamageType, 'radiant');

    // Un tiro NON da preset (kind='dice' senza provenienza spell) continua a
    // ripetere i valori congelati: la fix non deve cambiare il comportamento
    // dei bottoni dado.
    context.lastRoll = {
        kind: 'dice', sides: 8, qty: 3, mod: 0,
        qtyIsGlobal: false, modIsGlobal: false, effect: ''
    };
    context.currentQty = 9;
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 3, 'non-preset reroll must keep the frozen quantity');

    // I preset arma non hanno provenienza spell: restano sul percorso
    // mod-globale.
    context.lastRoll = {
        kind: 'dice', sides: 8, qty: 1, mod: 4,
        qtyIsGlobal: false, modIsGlobal: true, effect: 'melee-hit'
    };
    context.globalModifier = -2;
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].mod, -2, 'weapon reroll must read the current modifier');
    assert.equal(context.calls[0].qty, 1, 'weapon reroll must keep the frozen quantity');
}

function testQuantityControls() {
    const qtyButton = new FakeElement('button');
    const grid = new FakeElement('div');
    const stored = [];
    // updateQtyUI marca l'opzione attiva con classList/aria-pressed: servono
    // entrambi sui nodi fake perché l'assert sia reale.
    function createQtyNode(tagName) {
        const node = new FakeElement(tagName);
        const classes = new Set();
        node.classes = classes;
        node.classList = {
            add: name => classes.add(name),
            remove: name => classes.delete(name),
            toggle(name, force) {
                const on = force === undefined ? !classes.has(name) : Boolean(force);
                if (on) classes.add(name); else classes.delete(name);
            },
            contains: name => classes.has(name)
        };
        return node;
    }
    const context = {
        localStorage: {
            getItem: () => '5',
            setItem: (key, value) => stored.push({ key, value })
        },
        document: {
            createElement: createQtyNode,
            getElementById(id) {
                if (id === 'qtyBtn') return qtyButton;
                if (id === 'qtyOptionsGrid') return grid;
                return null;
            },
            querySelectorAll: selector => selector.includes('[data-qty-option]')
                ? grid.children.filter(child => child.dataset.qtyOption !== undefined)
                : []
        },
        t: (key, value) => `${key}:${value}`,
        closeModal() {}
    };
    vm.createContext(context);
    const initialization = section(
        html,
        "const QTY_STORAGE_KEY = 'golden-dice-qty';",
        '// Stato dell\'ultimo tiro effettuato'
    );
    const controls = section(
        html,
        'function updateQtyUI()',
        'function adjustFontSize('
    );
    vm.runInContext(`${initialization}
        ${controls}
        renderQtyOptions();
        updateQtyUI();
        this.getQty = function() { return currentQty; };
        this.chooseQty = setQty;`, context);

    assert.equal(context.getQty(), 5);
    assert.equal(qtyButton.textContent, '×5');
    assert.equal(grid.children.length, 12);
    assert.deepEqual(
        grid.children.map(button => Number(button.dataset.qtyOption)),
        Array.from({ length: 12 }, (_, index) => index + 1)
    );

    // L'opzione corrente è evidenziata già al boot (active + aria-pressed).
    const option = n => grid.children.find(child => child.dataset.qtyOption === String(n));
    assert.ok(option(5).classes.has('active'), 'current qty option is marked active at boot');
    assert.equal(option(5).getAttribute('aria-pressed'), 'true');
    assert.equal(option(8).getAttribute('aria-pressed'), 'false');

    context.chooseQty(13);
    assert.equal(context.getQty(), 5);
    assert.equal(stored.length, 0);
    context.chooseQty(8);
    assert.equal(context.getQty(), 8);
    assert.equal(qtyButton.textContent, '×8');
    assert.deepEqual(stored, [{ key: 'golden-dice-qty', value: '8' }]);

    // Dopo il cambio la nuova opzione è attiva e la vecchia torna neutra.
    assert.ok(option(8).classes.has('active'), 'new qty option is marked active after setQty');
    assert.equal(option(8).getAttribute('aria-pressed'), 'true');
    assert.ok(!option(5).classes.has('active'), 'previous qty option loses the active mark');
    assert.equal(option(5).getAttribute('aria-pressed'), 'false');
}

function testPresetSelectionWhileRolling() {
    let closes = 0;
    let configuratorOpens = 0;
    const rolls = [];
    const context = {
        isRolling: true,
        pendingSpellCast: null,
        SPELLS: [
            { id: 'fireBolt', level: 0, sides: 10, qty: 1, effect: 'fire' },
            { id: 'fireball', level: 3, sides: 6, qty: 8, effect: 'fireball' }
        ],
        WEAPONS: [{ id: 'longsword', sides: 8, versatileSides: 10, qty: 1, range: 'melee' }],
        closeActiveModal: () => { closes += 1; },
        closeSpellCastConfigurator() {},
        hasSpellDiceUpcast: spell => spell.id === 'fireball',
        openSpellCastConfigurator: () => { configuratorOpens += 1; },
        getRememberedSpellCast: spell => ({ slotLevel: spell.level, upcastDamageType: 'fire' }),
        normalizeSpellCastOptions: (spell, options) => ({
            slotLevel: spell.level === 0 ? 0 : options.slotLevel,
            upcastDamageType: options.upcastDamageType || 'fire'
        }),
        getSpellTerms: spell => [{ sides: spell.sides, qty: spell.qty }],
        getSpellModifier: () => 0,
        rollFormulaDice: (...args) => rolls.push(args),
        rollDice: (...args) => rolls.push(args)
    };
    vm.createContext(context);
    const source = functionsOf(
        html,
        'function selectSpellPreset(',
        'function rollSpellPreset(',
        'function rollWeaponPreset(',
        'function rollPreset('
    );
    vm.runInContext(`${source}
        this.selectSpell = selectSpellPreset;
        this.rollSpell = rollSpellPreset;
        this.rollWeapon = rollWeaponPreset;`, context);

    context.selectSpell('fireBolt');
    context.selectSpell('fireball');
    context.rollWeapon('longsword', false);
    assert.equal(closes, 0);
    assert.equal(rolls.length, 0);
    assert.equal(configuratorOpens, 0);

    // Una spell scalabile apre il configuratore; un trucchetto tira subito.
    context.isRolling = false;
    context.selectSpell('fireball');
    assert.equal(configuratorOpens, 1);
    assert.equal(rolls.length, 0);
    assert.equal(closes, 0);
    context.selectSpell('fireBolt');
    assert.equal(rolls.length, 1);
    assert.equal(closes, 1, 'spell card selection closes its modal');
    context.rollSpell('fireBolt');
    assert.equal(rolls.length, 2);
    assert.equal(closes, 1, 'spell reroll must not close a modal');
    context.rollWeapon('longsword', false);
    assert.equal(rolls.length, 3);
    assert.equal(closes, 2, 'weapon preset roll closes its modal');

    assert.equal(
        (html.match(/onRoll: function\(\) \{ selectSpellPreset\(s\.id, this\); \}/g) || []).length,
        2,
        'both spell-card renderers pass the source button to the configurator'
    );
}

function testAccessibilityAndMotion() {
    assert.equal((html.match(/role="dialog"/g) || []).length, 5);
    assert.equal((html.match(/aria-modal="true"/g) || []).length, 5);
    assert.match(html, /role="status" aria-live="polite"/);
    assert.match(html, /if \(!hapticEnabled \|\| !navigator\.vibrate \|\| document\.hidden/);
    assert.match(html, /if \(prefersReducedMotion\(\)\) return;/);
    assert.match(html, /e\.key !== 'Tab'/);
    assert.doesNotMatch(html, /function makePresetCardsAccessible/);
    assert.doesNotMatch(html, /aria-label="Toggle favorite"/);
    assert.match(html, /className = 'preset-roll'/);
    assert.match(html, /\.preset-card\s*\{[\s\S]*?display:\s*flex;/);
    assert.match(html, /\.versatile-roll\s*\{[\s\S]*?border-top:/);
    assert.doesNotMatch(html, /\.preset-roll\s*\{[\s\S]*?min-height:\s*100%/);
    assert.match(html, /data-i18n-aria-label="decreaseModifier"/);
    assert.match(html, /data-i18n-aria-label="increaseModifier"/);
    assert.match(html, /data-i18n-aria-label="currentModifier"/);
    assert.match(html, /'a\[href\], button:not\(\[disabled\]\)/);
    assert.match(html, /\.toast\s*\{[\s\S]*?z-index:\s*400;/);
    assert.match(html, /\.preset-section-label\s*\{[\s\S]*?color:\s*var\(--text-dim\)/);
    assert.match(html, /\.settings-label\s*\{[\s\S]*?color:\s*var\(--text-dim\)/);
    assert.match(html, /decreaseModifier:\s*"Decrease modifier"/);
    assert.match(html, /decreaseModifier:\s*"Diminuisci modificatore"/);
    assert.match(html, /increaseModifier:\s*"Increase modifier"/);
    assert.match(html, /increaseModifier:\s*"Aumenta modificatore"/);
    assert.match(html, /function renderSrdAttribution\(/);
    assert.match(html, /<label class="visually-hidden" for="spellSearch"/);
    assert.match(html, /<label class="visually-hidden" for="weaponSearch"/);
    assert.match(html, /\.qty-btn:focus-visible,[\s\S]*?outline:\s*2px solid var\(--gold\)/);
    assert.match(html, /id="favTabSpells" role="tab"[\s\S]*?aria-controls="overlayFavoritesPanel"/);
    assert.match(html, /id="favTabWeapons" role="tab"[\s\S]*?aria-controls="overlayFavoritesPanel"/);
    assert.match(html, /id="toastRegion" role="status" aria-live="polite" aria-atomic="true"/);
    assert.match(html, /event\.key === 'ArrowRight'/);
    assert.match(html, /event\.key === 'ArrowLeft'/);
}

function testTitleSparkAnimation() {
    assert.match(html, /\.particle\.title-spark\s*\{/);
    assert.match(html, /animation:\s*particleFly\s+1s/);
    assert.match(html, /p\.className = 'particle title-spark';/);
    assert.doesNotMatch(html, /@keyframes sparkFly/);
    assert.doesNotMatch(html, /--sx|--sy/);
}

function testNoPostRollCooldown() {
    assert.doesNotMatch(html, /LOCK_MS/);
    const releases = html.match(/^\s*isRolling = false;\s*$/gm) || [];
    assert.equal(releases.length, 4);
}

function testMultiDiceCollapse() {
    assert.match(html, /@keyframes multiDiceCollapse/);
    assert.match(html, /transition:\s*height var\(--multi-collapse-duration/);
    assert.match(html, /<div class="dice-stage" id="diceStage">/);
    assert.match(html, /\.result-area\s*\{[\s\S]*?height:\s*212px;/);
    assert.match(html, /\.dice-stage\s*\{[\s\S]*?height:\s*160px;/);
    assert.match(html, /\.dice-label\s*\{[\s\S]*?height:\s*52px;/);
    assert.match(
        html,
        /\.dice-multi-container\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?height:\s*160px;/
    );

    const densitySource = section(
        html,
        'function sizeMultiDiceGrid(',
        'function collapseMultiDice('
    );
    const densityContext = {};
    vm.createContext(densityContext);
    vm.runInContext(`${densitySource}; this.sizeGrid = sizeMultiDiceGrid;`, densityContext);
    const classesFor = count => {
        const classes = [];
        densityContext.sizeGrid(
            { classList: { add(name) { classes.push(name); } } },
            count
        );
        return classes;
    };
    assert.deepEqual(classesFor(12), []);
    assert.deepEqual(classesFor(13), ['dense-grid']);
    assert.deepEqual(classesFor(21), ['ultra-dense-grid']);

    const source = section(
        html,
        'function collapseMultiDice(',
        'function calculateTotal('
    );
    const timers = [];
    const containerClasses = new Set();
    const containerProperties = {};
    const makeStyle = properties => ({
        width: '',
        height: '',
        setProperty(name, value) { properties[name] = value; }
    });
    const container = {
        isConnected: true,
        style: makeStyle(containerProperties),
        classList: { add(name) { containerClasses.add(name); } },
        getBoundingClientRect() {
            return { left: 10, top: 20, width: 200, height: 112 };
        },
        get offsetHeight() { return 112; },
        remove() { this.isConnected = false; }
    };
    const dieProperties = [{}, {}];
    const dice = [
        {
            style: makeStyle(dieProperties[0]),
            getBoundingClientRect() {
                return { left: 10, top: 20, width: 52, height: 52 };
            }
        },
        {
            style: makeStyle(dieProperties[1]),
            getBoundingClientRect() {
                return { left: 90, top: 72, width: 52, height: 52 };
            }
        }
    ];
    const context = {
        MULTI_COLLAPSE_MS: 540,
        MULTI_RESULT_REVEAL_MS: 520,
        multiResultAnimation: null,
        prefersReducedMotion: () => false,
        setTimeout(callback, delay) {
            timers.push(delay);
            callback();
        }
    };
    vm.createContext(context);
    vm.runInContext(
        `${source}; this.collapse = collapseMultiDice; this.show = showMultiResult;`,
        context
    );

    let completed = 0;
    context.collapse(container, dice, () => { completed += 1; });
    assert.equal(completed, 1);
    assert.equal(container.isConnected, false);
    assert.equal(container.style.height, '160px');
    assert.ok(containerClasses.has('collapsing'));
    assert.equal(dieProperties[0]['--collapse-x'], '74px');
    assert.equal(dieProperties[0]['--collapse-y'], '54px');
    assert.equal(dieProperties[1]['--collapse-delay'], '9ms');
    assert.equal(timers[0], 589);

    const displayClasses = new Set();
    let animationOptions;
    let cancelledAnimations = 0;
    const display = {
        classList: { add(name) { displayClasses.add(name); } },
        animate(frames, options) {
            // 5 keyframe: pop → squash → rebound → riposo (WP2 reveal)
            assert.equal(frames.length, 5);
            animationOptions = options;
            return {
                cancel() { cancelledAnimations += 1; },
                addEventListener(type, callback) {
                    assert.equal(type, 'finish');
                    assert.equal(typeof callback, 'function');
                }
            };
        }
    };
    context.show(display);
    assert.ok(displayClasses.has('result'));
    assert.equal(animationOptions.duration, 520);
    context.show(display);
    assert.equal(cancelledAnimations, 1);

    const reducedContainer = {
        isConnected: true,
        remove() { this.isConnected = false; }
    };
    context.prefersReducedMotion = () => true;
    context.collapse(reducedContainer, [{}], () => { completed += 1; });
    assert.equal(completed, 2);
    assert.equal(reducedContainer.isConnected, false);
    assert.equal(timers.length, 1);
}

function testGraphicsRefresh() {
    // WP1 — facce pulite: dieSVGInner emette i quattro layer tonali
    // (base/shade/rim/sweep) e NESSUNA linea interna di faccetta: il volume
    // viene solo dai gradienti a 5 stop e dall'ombreggiatura.
    const diceSource = section(html, 'const DICE_SHAPES = {', 'function hexToRgba');
    const context = {};
    vm.createContext(context);
    vm.runInContext(`${diceSource}; this.shapes = DICE_SHAPES; this.inner = dieSVGInner;`, context);
    const shapeKeys = Object.keys(context.shapes).sort();
    for (const sides of shapeKeys) {
        const markup = context.inner(Number(sides));
        for (const layer of ['die-base', 'die-shade', 'die-rim', 'die-sweep']) {
            assert.ok(markup.includes(layer), `die ${sides} missing layer ${layer}`);
        }
    }
    assert.doesNotMatch(html, /die-facets|DICE_FACETS/, 'facet lines were removed for a clean design');
    assert.match(html, /\.die-shade :is\(polygon, rect, circle\)\s*\{\s*fill:\s*url\(#shadeGrad\)/);
    // Gradients a 5 stop: l'82% di raccordo è presente in tutti i goldGrad
    // (8, uno per tipo + default) più lo shadeGrad volumetrico.
    assert.equal((html.match(/<stop offset="82%"/g) || []).length, 9);
    // I bottoni della griglia ricevono la faccia metallica via JS.
    assert.match(html, /function initDiceButtonFaces\(/);
    assert.match(html, /initDiceButtonFaces\(\);/);

    // WP3 — particelle disegnate: particleStyle definito per ogni effetto e
    // nell'insieme ammesso; gli spawner nuovi esistono e i vecchi selettori
    // morti (.fx-bolt a barra) sono stati rimossi.
    const effectsSource = section(html, 'const EFFECTS = {', 'function hexToRgba');
    const effectsContext = {};
    vm.createContext(effectsContext);
    vm.runInContext(`${effectsSource}; this.effects = EFFECTS;`, effectsContext);
    const allowedStyles = ['ember', 'crystal', 'bubble', 'spark', 'ring', 'glyph'];
    for (const [name, e] of Object.entries(effectsContext.effects)) {
        assert.ok(allowedStyles.includes(e.particleStyle), `effect ${name} has invalid particleStyle`);
    }
    for (const fn of ['spawnFireOrb', 'spawnRadiantRays', 'spawnPsychicRipples',
                      'spawnDarkTendrils', 'spawnSlashArc', 'spawnArrowStreak',
                      'spawnCritBurst', 'spawnFumbleShroud']) {
        assert.match(html, new RegExp(`function ${fn}\\(`), `missing spawner ${fn}`);
    }
    assert.doesNotMatch(html, /\.fx-bolt\s*\{/);
    assert.match(html, /\.fx-bolt-svg\s*\{/);
    // Le saette sono polylines SVG generate a runtime, non barre CSS.
    assert.match(html, /fx-bolt-svg/);
    assert.match(html, /document\.createElementNS\(NS, 'path'\)/);

    // WP4 — toast tipizzati (crit/fumble) e momenti collegati ai call-site.
    assert.match(html, /function showToast\(msg, type\)/);
    assert.match(html, /showToast\(t\('crit20'\), 'crit'\)/);
    assert.match(html, /showToast\(t\('fumble1'\), 'fumble'\)/);
    assert.match(html, /\.toast\.crit\s*\{/);
    assert.match(html, /\.toast\.fumble\s*\{/);

    // WP2 — reveal: 5 keyframe con squash in showMultiResult, scia di
    // convergenza orientata e atterraggio a cascata.
    assert.match(html, /--collapse-angle/);
    assert.match(html, /rotate\(var\(--collapse-angle, 0rad\)\)/);
    assert.match(html, /\.dice-multi-die\.land\s*\{/);
    assert.match(html, /@keyframes dieLand/);
    assert.match(html, /@keyframes streakFlash/);
    // Vantaggio/svantaggio: il dado scartato viene DISTRUTTO (trema, si
    // crepa, scoppia in frammenti) e quello tenuto CONFERMATO (stamp +
    // anello dorato). Nello svantaggio il distrutto è il più alto.
    assert.match(html, /\.dice-split-half\.doomed\s*\{/);
    assert.match(html, /@keyframes doomTremble/);
    assert.match(html, /\.dice-split-half\.burst\s*\{/);
    assert.match(html, /\.die-frag\.frag-0/);
    assert.match(html, /@keyframes fragFly/);
    assert.match(html, /function spawnDieBurst\(/);
    assert.match(html, /function spawnConfirmRing\(/);
    assert.match(html, /\.fx-confirm-ring\s*\{/);
    assert.match(html, /@keyframes confirmStamp/);
    // Crepe tinte per modalità: rosse nello svantaggio, dorate nel vantaggio.
    assert.match(html, /const crackTint = isAdvantage \? '#f0c040' : '#ff3b30';/);
    assert.doesNotMatch(html, /\.dice-split-half\.loser/);
}

function testReviewFixes() {
    // M1 — FX palette: gli effetti che passano per la sequenza generica
    // fiamme/fumo DEVONO definire fx, altrimenti var(--flame-c*) è undefined
    // e gli elementi .fx-flame/.fx-smoke risultano invisibili.
    const effectsSource = section(html, 'const EFFECTS = {', 'function hexToRgba');
    const effectsContext = {};
    vm.createContext(effectsContext);
    vm.runInContext(`${effectsSource}; this.effects = EFFECTS;`, effectsContext);
    const genericEffects = ['fire', 'acid', 'force', 'poison', 'necrotic', 'psychic', 'radiant', 'fireball'];
    for (const name of genericEffects) {
        const fx = effectsContext.effects[name].fx;
        assert.ok(fx && fx.c1 && fx.c2 && fx.c3 && fx.smoke, `missing fx palette: ${name}`);
    }

    // M1 (regression): i tre effetti precedentemente scoperti.
    for (const name of ['necrotic', 'psychic', 'radiant']) {
        assert.deepEqual(Object.keys(effectsContext.effects[name].fx).sort(), ['c1', 'c2', 'c3', 'smoke']);
    }

    // D1 — nessun CDN: niente Google Fonts; i font sono self-hosted e in cache SW.
    assert.doesNotMatch(html, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
    assert.match(html, /url\('\.\/fonts\/medievalsharp-latin\.woff2'\)/);
    assert.match(serviceWorkerSource, /\.\/fonts\/medievalsharp-latin\.woff2/);
    assert.match(serviceWorkerSource, /\.\/fonts\/cinzel-latin\.woff2/);

    // M2 — le ricerche usano il dizionario EN per il fallback (helper
    // condiviso filterPresetCardsByQuery: 1 occorrenza).
    assert.equal(
        (html.match(/const enFallback = key && I18N\.en \? I18N\.en\[key\] \|\| '' : '';/g) || []).length,
        1
    );
    assert.match(html, /function filterPresetCardsByQuery\(/);
    assert.match(html, /function setupPresetSearch\(/);

    // Le card condividono dati strutturati e una sola factory per le armi.
    assert.doesNotMatch(html, /nameText\s*:/);
    assert.doesNotMatch(html, /weaponId\s*:/);
    assert.equal(
        (html.match(/'damage' \+ weapon\.damage\.charAt\(0\)\.toUpperCase\(\) \+ weapon\.damage\.slice\(1\)/g) || []).length,
        1
    );
    assert.equal((html.match(/buildWeaponPresetCard\([ws]\)/g) || []).length, 2);

    // M3 — pannello Preferiti: messaggio vuoto specifico per tab, sia EN che IT.
    assert.match(html, /favEmptySpells/);
    assert.match(html, /favEmptyWeapons/);
    assert.match(html, /empty\.setAttribute\('data-i18n', emptyKey\)/);

    // B3 — aria-label dei bottoni ± localizzabile.
    assert.match(html, /data-i18n-aria-label="decreaseModifier"/);
    assert.match(html, /data-i18n-aria-label="increaseModifier"/);
    assert.match(html, /decreaseModifier: "Decrease modifier"/);
    assert.match(html, /decreaseModifier: "Diminuisci modificatore"/);

    // B4 — un solo punto che mostra il toast installSuccess (evento appinstalled).
    assert.equal((html.match(/showToast\(t\('installSuccess'\)\)/g) || []).length, 1);

    // B5 — dopo l'aggiunta di un preferito si riporta il focus sulla stessa voce.
    assert.match(html, /#overlayFavoritesPanel \.p-name\[data-i18n="/);

    // B6/B-init — pattern vibrazione proporzionale ai tick, non costante unica.
    assert.doesNotMatch(html, /ROLL_VIBRATE_PATTERN/);
    assert.match(html, /function vibrateRoll\(ticks, tickMs\)/);
    assert.match(html, /vibrateRoll\(ADV_ROLL_TICKS\)/);
    const patternSource = functionsOf(html, 'function buildRollVibratePattern(');
    const patternContext = {};
    vm.createContext(patternContext);
    vm.runInContext(`${patternSource}; this.build = buildRollVibratePattern;`, patternContext);
    const p14 = patternContext.build(14);
    const p12 = patternContext.build(12);
    assert.equal(p14.length, 14 * 2);
    assert.equal(p12.length, 12 * 2);
    assert.equal(p12.reduce((a, b) => a + b, 0), 690); // < 720ms dello shuffle ADV
    assert.equal(p14[p14.length - 1], 20);
    // Cold-roll: la pausa del trotto segue il tickMs rallentato (84ms), così
    // la vibrazione dura quanto lo shuffle "congelato" (14×84ms).
    const pCold = patternContext.build(14, 84);
    assert.equal(pCold.reduce((a, b) => a + b, 0), 14 * 10 + 13 * 74 + 20);

    // B1 — notazione dado unificata su `d` minuscola.
    assert.doesNotMatch(html, /qty \+ 'D' \+ term\.sides/);
    assert.doesNotMatch(html, /'D' \+ sides/);
    assert.doesNotMatch(html, /\{0\}D\{1\}/);
    assert.doesNotMatch(html, /\$\{qty\}D\$\{sides\}/);

    // B2 — particelle proporzionali al massimale, non alla media.
    assert.match(html, /Math\.min\(sides, Math\.round\(sum \/ \(qty \* sides\) \* sides\)\)/);
    assert.match(html, /Math\.min\(refSides, Math\.round\(sum \/ maxSum \* refSides\)\)/);

    // Follow-up review — cronologia come lista semantica (ul/li, screen
    // reader annunciano "lista, N voci") e icone delle quantità: un solo
    // dado, quantità dichiarata una sola volta dall'etichetta ×N sotto
    // (niente badge a fianco: doppia informazione superflua).
    assert.match(html, /<ul class="history-list" id="historyList">/);
    assert.match(html, /document\.createElement\('li'\)/);
    assert.doesNotMatch(html, /'🎲'\.repeat/);
    assert.doesNotMatch(html, /qty-badge/);
    assert.match(html, /name\.textContent = '×' \+ quantity;/);

    // Follow-up review — Escape con testo nel campo di ricerca svuota la
    // query prima di chiudere la modale (comportamento type="search").
    assert.match(html, /const searchInput = e\.target\.closest\('input\.preset-search'\);/);
}

function testAuditFixes() {
    // I termini composti conservano e visualizzano il significato meccanico.
    const formatSource = functionsOf(
        html,
        'function formatDiceTerm(',
        'function formatDiceTerms('
    );
    const formatContext = {
        t(key, ...args) {
            if (key === 'termFireRay') return `fire (ray ${args[0]})`;
            return key;
        }
    };
    vm.createContext(formatContext);
    vm.runInContext(`${formatSource}; this.formatTerms = formatDiceTerms;`, formatContext);
    assert.equal(
        formatContext.formatTerms([
            { qty: 4, sides: 6, labelKey: 'termFire' },
            { qty: 2, sides: 6, labelKey: 'termFireRay', labelArgs: [2] }
        ]),
        '4d6 termFire + 2d6 fire (ray 2)'
    );
    assert.match(html, /const normalized = terms\.map\(cloneDiceTerm\);/);
    assert.match(html, /id="spellCastConfigurator"/);
    assert.match(html, /id="spellCastSlot"/);
    assert.match(html, /id="spellCastDamageType"/);
    assert.match(html, /choiceTermIndexes: \{ fire: 0, radiant: 1 \}/);
    assert.doesNotMatch(html, /setupSpellScaling|spell-scale-controls/);
    assert.match(html, /kind: 'spell',[\s\S]*?slotLevel:[\s\S]*?upcastDamageType:/);

    // Il tablist usa un solo tab nel tab order e supporta le frecce.
    function tab(id, kind) {
        const classes = new Set();
        const attributes = { 'data-fav-tab': kind };
        const listeners = {};
        return {
            id,
            classes,
            attributes,
            listeners,
            focused: false,
            classList: {
                toggle(name, active) {
                    if (active) classes.add(name); else classes.delete(name);
                }
            },
            getAttribute(name) { return attributes[name] ?? null; },
            setAttribute(name, value) { attributes[name] = String(value); },
            addEventListener(type, listener) { listeners[type] = listener; },
            focus() { this.focused = true; }
        };
    }
    const spellTab = tab('favTabSpells', 'spells');
    const weaponTab = tab('favTabWeapons', 'weapons');
    const tabs = [spellTab, weaponTab];
    const panel = {
        attributes: {},
        setAttribute(name, value) { this.attributes[name] = String(value); }
    };
    let renders = 0;
    const tabContext = {
        closeSpellCastConfigurator() {},
        favorites: { spells: new Set(), weapons: new Set(['club']) },
        document: {
            querySelectorAll: () => tabs,
            querySelector: () => tabs.find(item => item.classes.has('is-active')) || null,
            getElementById: id => id === 'overlayFavoritesPanel' ? panel : null
        },
        renderFavoritesPanel() { renders += 1; }
    };
    vm.createContext(tabContext);
    const tabSource = functionsOf(
        html,
        'function syncFavTabState(',
        'function setFavTab(',
        'function setupFavTabs('
    );
    vm.runInContext(`${tabSource}; setupFavTabs();`, tabContext);
    assert.equal(spellTab.attributes.tabindex, '-1');
    assert.equal(weaponTab.attributes.tabindex, '0');
    assert.equal(weaponTab.attributes['aria-selected'], 'true');
    assert.equal(panel.attributes['aria-labelledby'], 'favTabWeapons');
    let prevented = false;
    weaponTab.listeners.keydown({
        key: 'ArrowLeft',
        preventDefault() { prevented = true; }
    });
    assert.equal(prevented, true);
    assert.equal(spellTab.attributes.tabindex, '0');
    assert.equal(spellTab.focused, true);
    assert.equal(renders, 1);

    // Un nuovo tiro deve ripulire tutti i contenitori FX, non soltanto il primo.
    const effects = [
        { removed: false, remove() { this.removed = true; } },
        { removed: false, remove() { this.removed = true; } }
    ];
    const fxContext = {
        document: {
            getElementById: () => ({ querySelectorAll: () => effects })
        }
    };
    vm.createContext(fxContext);
    vm.runInContext(
        `${functionsOf(html, 'function clearFxContainer(')}; clearFxContainer();`,
        fxContext
    );
    assert.ok(effects.every(effect => effect.removed));

    // La modalità d20 deve viaggiare anche nella voce di cronologia.
    assert.match(html, /const pairDetails = `\$\{modeLabel\} \[\$\{r1\},\$\{r2\}\]`;/);
    assert.match(html, /addHistory\(-20, picked, mod, total, pairDetails\);/);

    // La pipeline blocca il deploy se la suite fallisce.
    assert.match(ciSource, /image:\s*node:22-alpine/);
    assert.match(ciSource, /node tests\/run-tests\.js/);
    assert.match(ciSource, /needs:[\s\S]*?- test/);

    // La procedura E2E non contiene path/versioni locali né selettori ordinali.
    assert.match(verifyGuide, /PLAYWRIGHT_CHROMIUM_EXECUTABLE/);
    assert.match(verifyGuide, /data-preset-id=\\?"fireball\\?"/);
    assert.doesNotMatch(verifyGuide, /home\/gmark|chromium_headless_shell-1234/);
    assert.doesNotMatch(verifyGuide, /preset-card:nth-child/);
    assert.match(verifyGuide, /4 layer `\.die-base\/\.die-shade\/\.die-rim\/\.die-sweep`/);
}

function testHapticPreference() {
    const source = functionsOf(html, 'function vibrateCrit(');
    const calls = [];
    const context = {
        hapticEnabled: false,
        navigator: { vibrate: pattern => calls.push(pattern) },
        document: { hidden: false },
        prefersReducedMotion: () => false
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.runCrit = vibrateCrit;`, context);
    context.runCrit(true);
    assert.equal(calls.length, 0);
    context.hapticEnabled = true;
    context.runCrit(true);
    assert.equal(calls.length, 1);
    context.document.hidden = true;
    context.runCrit(false);
    assert.equal(calls.length, 1);
}

function testHapticToggleReducedMotion() {
    const source = functionsOf(html, 'function setHaptic(');
    const calls = [];
    const context = {
        hapticEnabled: true,
        HAPTIC_STORAGE_KEY: 'golden-dice-haptic',
        localStorage: { setItem() {} },
        applyI18n() {},
        navigator: { vibrate: pattern => calls.push(pattern) },
        prefersReducedMotion: () => true,
        document: { hidden: false }
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.toggleHaptic = setHaptic;`, context);
    context.toggleHaptic(false);
    context.toggleHaptic(true);
    assert.deepEqual(calls, [0]);
}

function testInstallSuccessNotification() {
    const source = section(html, 'function notifyInstallSuccess()', 'async function installApp()');
    let toastCount = 0;
    const context = {
        installSuccessNotified: false,
        showToast() { toastCount += 1; },
        t: () => 'installed',
        document: { getElementById: () => null },
        window: {
            matchMedia: () => ({ matches: false }),
            navigator: { standalone: false }
        }
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.notify = notifyInstallSuccess;`, context);
    context.notify();
    context.notify();
    assert.equal(toastCount, 1);
    assert.equal((html.match(/notifyInstallSuccess\(\);/g) || []).length, 2);
}

async function testInstallStateAndSecurity() {
    const listeners = {};
    const alerts = [];
    const title = new FakeElement('span');
    const description = new FakeElement('span');
    const installButton = {
        disabled: false,
        querySelector(selector) {
            if (selector === '.lang-code') return title;
            if (selector === '.lang-name') return description;
            return null;
        }
    };
    const context = {
        installedThisSession: false,
        deferredInstallPrompt: null,
        installSuccessNotified: false,
        window: {
            isSecureContext: false,
            location: { protocol: 'http:' },
            navigator: { standalone: false },
            matchMedia: () => ({ matches: false }),
            addEventListener(type, handler) { listeners[type] = handler; }
        },
        navigator: { userAgent: 'Desktop', maxTouchPoints: 0 },
        document: { getElementById: id => id === 'installAppBtn' ? installButton : null },
        t: key => key,
        alert: message => alerts.push(message),
        showToast() {},
        console
    };
    vm.createContext(context);
    const source = section(
        html,
        'function isAppInstalled()',
        'function setHaptic('
    );
    vm.runInContext(`${source}
        this.install = installApp;`, context);

    await context.install();
    assert.deepEqual(alerts, ['secureInstallRequired']);
    context.window.isSecureContext = true;
    context.window.location.protocol = 'file:';
    await context.install();
    assert.equal(alerts.at(-1), 'secureInstallRequired', 'secure file URLs cannot install a PWA');
    context.window.location.protocol = 'https:';
    await context.install();
    assert.equal(alerts.at(-1), 'browserInstallInstructions');
    context.window.location.protocol = 'http:';
    await context.install();
    assert.equal(alerts.at(-1), 'browserInstallInstructions', 'secure localhost must remain supported');
    listeners.appinstalled();
    assert.equal(context.installedThisSession, true);
    assert.equal(installButton.disabled, true);
    assert.equal(title.textContent, 'appInstalled');
    assert.equal(description.textContent, 'appInstalledDesc');
}

function testPwaUpdateConsent() {
    const source = section(
        html,
        'let waitingServiceWorker = null;',
        "document.addEventListener('dblclick'"
    );
    const serviceWorkerEvents = {};
    let reloads = 0;
    let postedMessage = null;
    const context = {
        isPwaContext: () => true,
        navigator: {
            serviceWorker: {
                controller: null,
                addEventListener(type, handler) { serviceWorkerEvents[type] = handler; },
                register: async () => ({})
            }
        },
        window: {
            isSecureContext: true,
            location: { reload() { reloads += 1; } },
            addEventListener() {},
            setInterval() {}
        },
        document: {
            hidden: false,
            getElementById() { return null; },
            addEventListener() {}
        },
        Date,
        console
    };
    vm.createContext(context);
    vm.runInContext(`${source}
        this.applyUpdate = applyAppUpdate;
        this.setWaitingWorker = worker => { waitingServiceWorker = worker; };`, context);
    serviceWorkerEvents.controllerchange();
    assert.equal(reloads, 0);
    context.setWaitingWorker({
        postMessage(message) { postedMessage = message; }
    });
    context.applyUpdate();
    assert.equal(postedMessage.type, 'SKIP_WAITING');
    serviceWorkerEvents.controllerchange();
    serviceWorkerEvents.controllerchange();
    assert.equal(reloads, 1);

    // A second tab receives controllerchange BEFORE consenting to reload.
    const secondTabEvents = {};
    let secondTabReloads = 0;
    let unnecessaryMessages = 0;
    const activatedElsewhere = {
        state: 'activating',
        postMessage() { unnecessaryMessages += 1; }
    };
    const secondContext = {
        ...context,
        navigator: {
            serviceWorker: {
                controller: activatedElsewhere,
                addEventListener(type, handler) { secondTabEvents[type] = handler; }
            }
        },
        window: {
            ...context.window,
            location: { reload() { secondTabReloads += 1; } }
        }
    };
    vm.createContext(secondContext);
    vm.runInContext(`${source}
        this.applyUpdate = applyAppUpdate;
        this.setWaitingWorker = worker => { waitingServiceWorker = worker; };`, secondContext);
    secondContext.setWaitingWorker(activatedElsewhere);
    secondTabEvents.controllerchange();
    assert.equal(secondTabReloads, 0, 'another tab must not reload this page without consent');
    secondContext.applyUpdate();
    assert.equal(secondTabReloads, 1, 'consent must reload even after controllerchange already happened');
    assert.equal(unnecessaryMessages, 0);
    secondContext.applyUpdate();
    secondTabEvents.controllerchange();
    assert.equal(secondTabReloads, 1, 'repeated consent or controller events must not reload twice');
}

async function testServiceWorker() {
    const handlers = {};
    const puts = [];
    const openedCaches = [];
    let fetchImplementation;
    let matchImplementation = async () => undefined;
    let rejectPut = false;
    const appCache = {
        addAll: async () => {},
        match: (...args) => matchImplementation(...args),
        put: async (key, value) => {
            if (rejectPut) throw new Error('quota');
            puts.push({ key, value });
        }
    };
    const context = {
        URL,
        Promise,
        Response,
        self: {
            location: {
                origin: 'https://example.test',
                href: 'https://example.test/app/service-worker.js'
            },
            clients: { claim: async () => {} },
            skipWaiting() {},
            addEventListener(type, handler) { handlers[type] = handler; }
        },
        caches: {
            open: async name => {
                openedCaches.push(name);
                return appCache;
            },
            keys: async () => [],
            delete: async () => true
        },
        fetch: (...args) => fetchImplementation(...args)
    };
    vm.createContext(context);
    vm.runInContext(serviceWorkerSource, context);

    const response = (status, name, url) => ({
        status,
        name,
        url,
        ok: status >= 200 && status < 300,
        clone() { return { status, name: `${name}-clone`, url, ok: this.ok }; }
    });
    async function navigate(pathname, fetchResult) {
        puts.length = 0;
        fetchImplementation = async () => {
            if (fetchResult instanceof Error) throw fetchResult;
            return fetchResult;
        };
        let promise;
        handlers.fetch({
            request: {
                method: 'GET',
                mode: 'navigate',
                url: `https://example.test${pathname}`
            },
            respondWith(value) { promise = value; }
        });
        return { result: await promise, puts: [...puts] };
    }

    let outcome = await navigate(
        '/app/golden-dice.html',
        response(200, 'app', 'https://example.test/app/golden-dice.html')
    );
    assert.equal(outcome.puts.length, 1);
    assert.equal(outcome.puts[0].key, './golden-dice.html');

    outcome = await navigate(
        '/app/golden-dice.html',
        response(404, 'missing', 'https://example.test/app/golden-dice.html')
    );
    assert.equal(outcome.puts.length, 0);

    outcome = await navigate(
        '/app/golden-dice.html',
        response(200, 'login', 'https://example.test/login')
    );
    assert.equal(outcome.puts.length, 0);

    rejectPut = true;
    const networkResponse = response(
        200,
        'network',
        'https://example.test/app/golden-dice.html'
    );
    outcome = await navigate('/app/golden-dice.html', networkResponse);
    assert.equal(outcome.result, networkResponse);
    rejectPut = false;

    // Le richieste non appartenenti alla shell non vengono intercettate né
    // memorizzate, lasciando al browser la normale semantica di rete.
    let dynamicIntercepted = false;
    handlers.fetch({
        request: {
            method: 'GET',
            mode: 'cors',
            url: 'https://example.test/app/api/private'
        },
        respondWith() { dynamicIntercepted = true; }
    });
    assert.equal(dynamicIntercepted, false);

    // Asset della shell non in cache con rete assente: respondWith deve
    // risolversi con un 504 esplicito, non rigettare (errore di rete opaco).
    let assetPromise;
    fetchImplementation = async () => { throw new Error('offline'); };
    handlers.fetch({
        request: {
            method: 'GET',
            mode: 'no-cors',
            url: 'https://example.test/app/icons/icon-192.png'
        },
        respondWith(value) { assetPromise = value; }
    });
    const offlineAsset = await assetPromise;
    assert.equal(offlineAsset.status, 504);

    const fallback = response(
        200,
        'offline',
        'https://example.test/app/golden-dice.html'
    );
    matchImplementation = async request =>
        request === './golden-dice.html' ? fallback : undefined;
    outcome = await navigate('/app/unavailable', new Error('offline'));
    assert.equal(outcome.result, fallback);
    assert.ok(openedCaches.every(name => name.startsWith('golden-dice-sha256-')));
    assert.doesNotMatch(serviceWorkerSource, /caches\.match\(/);
    assert.match(serviceWorkerSource, /APP_SHELL_URLS\.has\(requestUrl\.href\)/);
}

// M1 — i timer FX schedulati non devono appendere figli a un contenitore già
// rimosso: un nuovo tiro richiama clearFxContainer(), ma le callback in
// differita restavano vive per ~4s a popolare un nodo orfano.
function testFxHelpersSkipDetachedContainer() {
    const source = functionsOf(
        html,
        'function spawnFxFlame(',
        'function isFxLive(',
        'function spawnFxSmoke('
    );
    const makeContainer = isConnected => ({
        isConnected,
        children: [],
        appendChild(node) { this.children.push(node); return node; }
    });
    const detached = makeContainer(false);
    const attached = makeContainer(true);
    const context = {
        document: {
            createElement: () => ({
                className: '',
                style: { setProperty() {} },
                dataset: {}
            })
        },
        setTimeout: () => 0
    };
    vm.createContext(context);
    vm.runInContext(
        `${source}; this.api = { flame: spawnFxFlame, smoke: spawnFxSmoke };`,
        context
    );
    context.api.flame(detached, 0);
    context.api.smoke(detached, 0);
    assert.equal(detached.children.length, 0, 'detached container must stay empty');
    context.api.flame(attached, 0);
    context.api.smoke(attached, 0);
    assert.equal(attached.children.length, 2, 'attached container still receives FX');
}

// M2 — la ricerca degli overlay va azzerata alla riapertura, altrimenti la
// lista ricompare filtrata senza motivo apparente. Il filtro viene riapplicato
// tramite l'applier registrato da setupPresetSearch in presetSearchAppliers,
// non sintetizzando un evento 'input' (non-bubbling: non raggiungerebbe un
// listener delegato).
function testPresetSearchResetsOnOpen() {
    const source = functionsOf(
        html,
        'function isModalOverlayId(',
        'function resetPresetSearch(',
        'function showModal('
    );
    let applies = 0;
    const apply = () => { applies += 1; };
    const input = { value: 'fuoco' };
    const overlay = {
        id: 'overlayMagia',
        classList: { add() {}, contains: () => false },
        setAttribute() {},
        querySelectorAll: selector => (selector === 'input.preset-search' ? [input] : []),
        querySelector: () => null
    };
    const context = {
        MODAL_OVERLAY_IDS: ['overlayMagia'],
        document: { getElementById: () => overlay },
        renderFavoritesPanel() {},
        setTimeout() {},
        presetSearchAppliers: new Map([[input, apply]])
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.show = showModal;`, context);

    context.show('overlayMagia');
    assert.equal(input.value, '', 'search must be cleared when the overlay opens');
    assert.equal(applies, 1, 'filter must be reapplied after clearing');

    applies = 0;
    context.show('overlayMagia');
    assert.equal(applies, 0, 'an already empty search must not re-run the filter');
}

// M3 — un solo toast per volta: crit/fumble e conferme arrivavano sovrapposti.
// Il toast sostituito esce con un rapido fade-out (classe .toast-gone e
// rimozione a 180ms) invece di sparire a piena opacità.
function testToastIsReplacedNotStacked() {
    const source = section(html, 'let activeToast = null;', 'function vibrateCrit(');
    const timers = [];
    const body = [];
    function createToastNode() {
        const node = {
            className: '',
            textContent: '',
            isConnected: true,
            classes: [],
            remove() {
                node.isConnected = false;
                const index = body.indexOf(node);
                if (index >= 0) body.splice(index, 1);
            },
            setAttribute(name, value) { node[name] = String(value); }
        };
        node.classList = { add: name => node.classes.push(name) };
        return node;
    }
    const context = {
        document: {
            createElement: createToastNode,
            getElementById: id => id === 'toastRegion'
                ? { appendChild: node => body.push(node) }
                : null,
            querySelectorAll: selector =>
                selector === '.toast.toast-gone'
                    ? body.filter(node => node.classes.includes('toast-gone'))
                    : [],
            body: { appendChild: node => body.push(node) }
        },
        setTimeout(callback, delay) { timers.push({ callback, delay }); return timers.length; }
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.toast = showToast;`, context);
    const advance = ms => {
        for (let i = timers.length - 1; i >= 0; i--) {
            if (timers[i].delay <= ms) timers.splice(i, 1)[0].callback();
        }
    };

    context.toast('crit20');
    context.toast('favAdded');
    assert.equal(body.length, 2, 'the replaced toast stays in the DOM during its fade-out');
    assert.deepEqual(body[0].classes, ['toast-gone'], 'the replaced toast starts its quick fade-out');
    assert.equal(body[0]['aria-hidden'], 'true', 'the fading toast leaves the accessibility tree');
    advance(180);
    assert.equal(body.length, 1, 'only one toast may be visible after the fade-out');
    assert.equal(body[0].textContent, 'favAdded', 'the newest message wins');

    advance(2000);
    assert.equal(body.length, 0, 'the toast disappears once its timer fires');

    context.toast('afterTimeout');
    assert.equal(body.length, 1, 'a new toast works after the previous expired');

    // Burst di sostituzioni ravvicinate: al massimo un nodo in uscita oltre a
    // quello attivo, indipendentemente da quanti toast arrivano <180ms.
    context.toast('burst1');
    context.toast('burst2');
    context.toast('burst3');
    assert.equal(body.length, 2, 'a burst leaves at most one fading node plus the active one');
    advance(180);
    assert.equal(body.length, 1);
    assert.equal(body[0].textContent, 'burst3', 'the last burst message wins');
}

// M4 — l'input del modificatore è readonly: l'onchange era ineseguibile.
function testModifierInputHasNoDeadHandler() {
    const input = html.match(/<input type="text" id="modifier"[\s\S]*?>/);
    assert.ok(input, 'modifier input must exist');
    assert.match(input[0], /readonly/, 'modifier stays read-only');
    assert.doesNotMatch(
        input[0],
        /onchange=/,
        'a read-only input never fires change: the handler was dead code'
    );
    assert.ok(
        /modifierInput\.value = formatMod\(/.test(html),
        'formatting must still happen through changeMod()/updateModDisplay()'
    );
}

async function main() {
    testSyntaxAndMetadata();
    testSpellDataAndScaling();
    testSpellCastConfigurator();
    testWeaponsAndTotals();
    testPresetRendering();
    testModalCloseNavigation();
    testRerollProvenance();
    testSpellRerollUsesFrozenCast();
    testQuantityControls();
    testPresetSelectionWhileRolling();
    testAccessibilityAndMotion();
    testTitleSparkAnimation();
    testNoPostRollCooldown();
    testMultiDiceCollapse();
    testGraphicsRefresh();
    testReviewFixes();
    testAuditFixes();
    testHapticPreference();
    testHapticToggleReducedMotion();
    testInstallSuccessNotification();
    await testInstallStateAndSecurity();
    testPwaUpdateConsent();
    await testServiceWorker();
    testFxHelpersSkipDetachedContainer();
    testPresetSearchResetsOnOpen();
    testToastIsReplacedNotStacked();
    testModifierInputHasNoDeadHandler();
    console.log('Golden Dice regression suite: all tests passed');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
