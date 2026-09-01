'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'golden-dice.html'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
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
    }

    appendChild(child) {
        this.children.push(child);
        child.parentNode = this;
        return child;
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

    addEventListener() {}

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
            setScale(characterLevel, slotIncrease) {
                currentCharacterLevel = characterLevel;
                currentSlotIncrease = slotIncrease;
            }
        };`, context);

    const api = context.spellApi;
    const byId = id => api.spells.find(spell => spell.id === id);
    assert.equal(new Set(api.spells.map(spell => spell.id)).size, api.spells.length);
    assert.equal(byId('blight').sides, 8);
    assert.equal(byId('blight').qty, 8);

    api.setScale(5, 0);
    assert.equal(api.formula(byId('fireBolt')), '2d10');
    api.setScale(17, 0);
    assert.equal(api.formula(byId('eldritchBlast')), '1d10 + 1d10 + 1d10 + 1d10');

    api.setScale(1, 1);
    assert.equal(api.formula(byId('magicMissile')), '4d4+4');
    assert.equal(api.formula(byId('acidArrow')), '5d4 + 3d4');
    assert.equal(api.formula(byId('scorchingRay')), '2d6 + 2d6 + 2d6 + 2d6');
    assert.equal(api.formula(byId('spiritualWeapon')), '1d8+mod');
    api.setScale(1, 2);
    assert.equal(api.formula(byId('spiritualWeapon')), '2d8+mod');
    api.setScale(1, 8);
    assert.equal(api.formula(byId('blight')), '13d8');

    for (const characterLevel of [1, 5, 11, 17]) {
        for (let slotIncrease = 0; slotIncrease <= 8; slotIncrease++) {
            api.setScale(characterLevel, slotIncrease);
            for (const spell of api.spells) {
                const terms = api.terms(spell);
                assert.ok(terms.length > 0, spell.id);
                terms.forEach(term => {
                    assert.ok(Number.isInteger(term.qty) && term.qty > 0, spell.id);
                    assert.ok([4, 6, 8, 10, 12, 20, 100].includes(term.sides), spell.id);
                });
                assert.doesNotMatch(api.formula(spell), /NaN|undefined/, spell.id);
            }
        }
    }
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

    const totalSource = section(html, 'function calculateTotal(', '// Pattern di vibrazione');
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
        '// Normalizza una stringa di ricerca:'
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
        '// Genera dinamicamente le sezioni "Trucchetti"'
    );
    const weaponRenderSource = section(
        html,
        'const WEAPONS = [',
        '// Filtra le card in #overlayArmiPanel'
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
        formatSpellFormula: () => '1d6',
        rollSpellPreset() {},
        buildPresetCard: config => ({ config }),
        buildWeaponPresetCard: weapon => ({ weapon }),
        applyI18n() {},
        updateFavoriteUI() {}
    };
    vm.createContext(favoriteContext);
    const favoritesSource = section(
        html,
        'function renderFavoritesPanel()',
        '// setupFavTabs()'
    );
    vm.runInContext(`${favoritesSource}
        this.renderFavorites = renderFavoritesPanel;`, favoriteContext);
    favoriteContext.renderFavorites();
    assert.equal(favoritesPanel.children[0].children.length, favoriteSpells.length);
    activeTab = 'weapons';
    favoriteContext.renderFavorites();
    assert.equal(favoritesPanel.children[0].children.length, favoriteWeapons.length);
}

function testRerollProvenance() {
    const source = section(
        html,
        'function rerollOrInitial()',
        "display.addEventListener('click', rerollOrInitial)"
    );
    const context = {
        isRolling: false,
        currentQty: 2,
        globalModifier: 1,
        lastRoll: {
            kind: 'dice', sides: 8, qty: 2, mod: 1,
            qtyIsGlobal: true, modIsGlobal: true, effect: ''
        },
        calls: [],
        getModifier: () => context.globalModifier,
        rollFormulaDice() {},
        rollD20Pair() {}
    };
    context.rollDice = (sides, qtyOverride, modOverride, effect) => {
        context.calls.push({ sides, qtyOverride, modOverride, effect });
        context.lastRoll = {
            kind: 'dice', sides, effect,
            qty: qtyOverride === undefined ? context.currentQty : qtyOverride,
            mod: modOverride === undefined ? context.globalModifier : modOverride,
            qtyIsGlobal: qtyOverride === undefined,
            modIsGlobal: modOverride === undefined
        };
    };
    vm.createContext(context);
    vm.runInContext(`${source}; rerollOrInitial();`, context);
    context.currentQty = 5;
    context.globalModifier = 7;
    vm.runInContext('rerollOrInitial();', context);
    assert.equal(context.calls.length, 2);
    assert.equal(context.calls[1].qtyOverride, undefined);
    assert.equal(context.calls[1].modOverride, undefined);
    assert.equal(context.lastRoll.qty, 5);
    assert.equal(context.lastRoll.mod, 7);

    context.lastRoll = null;
    context.currentQty = 12;
    vm.runInContext('rerollOrInitial();', context);
    assert.equal(context.calls[2].sides, 20);
    assert.equal(context.calls[2].qtyOverride, 1);
}

// Il reroll di un preset incantesimo deve ricalcolare la formula dagli slider
// correnti (Character level / Higher-level slot), non ripetere i termini
// congelati al momento del tiro: alzare lo slot dopo un tiro e premere il
// display ripeteva 8d6 invece di 11d6.
function testSpellRerollUsesCurrentScaling() {
    const spellsSource = section(html, 'const SPELLS = [', 'function renderSpellPresets()');
    const presetSource = section(
        html,
        'function rollSpellPreset(spellId)',
        "// Click fuori dall'overlay per chiudere"
    );
    const rerollSource = section(
        html,
        'function rerollOrInitial()',
        "display.addEventListener('click', rerollOrInitial)"
    );
    const context = {
        isRolling: false,
        currentQty: 1,
        globalModifier: 0,
        lastRoll: null,
        calls: [],
        getModifier: () => context.globalModifier,
        closeActiveModal() {},
        rollDice(sides, qtyOverride, modOverride, effect, spellId) {
            const qty = qtyOverride !== undefined ? qtyOverride : context.currentQty;
            const mod = modOverride !== undefined ? modOverride : context.getModifier();
            context.calls.push({ fn: 'rollDice', sides, qty, mod, effect });
            context.lastRoll = {
                kind: 'dice', sides, qty, mod,
                qtyIsGlobal: qtyOverride === undefined,
                modIsGlobal: modOverride === undefined,
                effect: effect || '',
                spellId: spellId || ''
            };
        },
        rollFormulaDice(terms, modOverride, effect, spellId) {
            const mod = modOverride !== undefined ? modOverride : context.getModifier();
            context.calls.push({
                fn: 'rollFormulaDice',
                terms: terms.map(term => ({ qty: term.qty, sides: term.sides })),
                mod, effect
            });
            context.lastRoll = {
                kind: 'formula',
                terms: terms.map(term => ({ qty: term.qty, sides: term.sides })),
                mod,
                modIsGlobal: modOverride === undefined,
                effect: effect || '',
                spellId: spellId || ''
            };
        }
    };
    vm.createContext(context);
    vm.runInContext(`${spellsSource}
        ${presetSource}
        ${rerollSource}
        this.api = {
            rollSpell: rollSpellPreset,
            reroll: rerollOrInitial,
            setScale(level, slot) {
                currentCharacterLevel = level;
                currentSlotIncrease = slot;
            },
            spell: id => SPELLS.find(entry => entry.id === id)
        };`, context);
    const api = context.api;

    // Trucchetto: il moltiplicatore per livello deve essere riapplicato.
    api.setScale(1, 0);
    api.rollSpell('fireBolt');
    assert.deepEqual(context.calls[0], { fn: 'rollDice', sides: 10, qty: 1, mod: 0, effect: 'fire' });
    api.setScale(5, 0);
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 2, 'cantrip multiplier must follow character level');

    // Upcast: la quantità deve seguire lo slot corrente, non il tiro originale.
    api.setScale(1, 0);
    context.calls.length = 0;
    api.rollSpell('fireball');
    assert.equal(context.calls.length, 1);
    assert.equal(context.lastRoll.spellId, 'fireball');
    api.setScale(1, 3);
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 11, 'upcast must be recalculated at reroll');

    // Formula multi-termine: anche i termini congelati vanno ricalcolati.
    api.setScale(1, 0);
    context.calls.length = 0;
    api.rollSpell('scorchingRay');
    assert.equal(context.lastRoll.spellId, 'scorchingRay');
    assert.equal(context.calls[0].terms.length, 3);
    api.setScale(1, 1);
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].terms.length, 4, 'appended term must be recalculated');

    // Un tiro NON da preset (nessuno spellId) continua a ripetere i valori
    // congelati: la fix non deve cambiare il comportamento dei bottoni dado.
    context.lastRoll = {
        kind: 'dice', sides: 8, qty: 3, mod: 0,
        qtyIsGlobal: false, modIsGlobal: false, effect: '', spellId: ''
    };
    context.currentQty = 9;
    context.calls.length = 0;
    api.reroll();
    assert.equal(context.calls[0].qty, 3, 'non-preset reroll must keep the frozen quantity');

    // I preset arma non passano spellId: restano sul percorso mod-globale.
    context.lastRoll = {
        kind: 'dice', sides: 8, qty: 1, mod: 4,
        qtyIsGlobal: false, modIsGlobal: true, effect: 'melee-hit', spellId: ''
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
    const context = {
        localStorage: {
            getItem: () => '5',
            setItem: (key, value) => stored.push({ key, value })
        },
        document: {
            createElement: tagName => new FakeElement(tagName),
            getElementById(id) {
                if (id === 'qtyBtn') return qtyButton;
                if (id === 'qtyOptionsGrid') return grid;
                return null;
            }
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
    context.chooseQty(13);
    assert.equal(context.getQty(), 5);
    assert.equal(stored.length, 0);
    context.chooseQty(8);
    assert.equal(context.getQty(), 8);
    assert.equal(qtyButton.textContent, '×8');
    assert.deepEqual(stored, [{ key: 'golden-dice-qty', value: '8' }]);
}

function testPresetSelectionWhileRolling() {
    let closes = 0;
    const rolls = [];
    const context = {
        isRolling: true,
        SPELLS: [{ id: 'fireBolt', sides: 10, qty: 1, effect: 'fire' }],
        WEAPONS: [{ id: 'longsword', sides: 8, versatileSides: 10, qty: 1, range: 'melee' }],
        closeActiveModal: () => { closes += 1; },
        getSpellTerms: spell => [{ sides: spell.sides, qty: spell.qty }],
        getSpellModifier: () => 0,
        rollFormulaDice: (...args) => rolls.push(args),
        rollDice: (...args) => rolls.push(args)
    };
    vm.createContext(context);
    const source = section(
        html,
        'function rollSpellPreset(spellId)',
        '// Click fuori dall\'overlay per chiudere'
    );
    vm.runInContext(`${source}
        this.rollSpell = rollSpellPreset;
        this.rollWeapon = rollWeaponPreset;`, context);

    context.rollSpell('fireBolt');
    context.rollWeapon('longsword', false);
    assert.equal(closes, 0);
    assert.equal(rolls.length, 0);

    context.isRolling = false;
    context.rollSpell('fireBolt');
    assert.equal(closes, 1);
    assert.equal(rolls.length, 1);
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
        '/* FLIP semplificato'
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
        '// I tiri generici possono produrre risultati negativi.'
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
            assert.equal(frames.length, 4);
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
    assert.match(html, /function vibrateRoll\(ticks\)/);
    assert.match(html, /vibrateRoll\(ADV_ROLL_TICKS\)/);
    const patternSource = section(html, 'function buildRollVibratePattern(', '// Limite del modificatore');
    const patternContext = {};
    vm.createContext(patternContext);
    vm.runInContext(`${patternSource}; this.build = buildRollVibratePattern;`, patternContext);
    const p14 = patternContext.build(14);
    const p12 = patternContext.build(12);
    assert.equal(p14.length, 14 * 2);
    assert.equal(p12.length, 12 * 2);
    assert.equal(p12.reduce((a, b) => a + b, 0), 690); // < 720ms dello shuffle ADV
    assert.equal(p14[p14.length - 1], 20);

    // B1 — notazione dado unificata su `d` minuscola.
    assert.doesNotMatch(html, /qty \+ 'D' \+ term\.sides/);
    assert.doesNotMatch(html, /'D' \+ sides/);
    assert.doesNotMatch(html, /\{0\}D\{1\}/);
    assert.doesNotMatch(html, /\$\{qty\}D\$\{sides\}/);

    // B2 — particelle proporzionali al massimale, non alla media.
    assert.match(html, /Math\.min\(sides, Math\.round\(sum \/ \(qty \* sides\) \* sides\)\)/);
    assert.match(html, /Math\.min\(refSides, Math\.round\(sum \/ maxSum \* refSides\)\)/);
}

function testHapticPreference() {
    const source = section(html, 'function vibrateCrit(', '// vibrateRoll()');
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
    const source = section(html, 'function setHaptic(enabled)', '// Gli overlay');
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
        '// setHaptic(enabled)'
    );
    vm.runInContext(`${source}
        this.install = installApp;`, context);

    await context.install();
    assert.deepEqual(alerts, ['secureInstallRequired']);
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
}

async function testServiceWorker() {
    const handlers = {};
    const puts = [];
    let fetchImplementation;
    let matchImplementation = async () => undefined;
    let rejectPut = false;
    const context = {
        URL,
        Promise,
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
            open: async () => ({
                addAll: async () => {},
                put: async (key, value) => {
                    if (rejectPut) throw new Error('quota');
                    puts.push({ key, value });
                }
            }),
            match: (...args) => matchImplementation(...args),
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

    const fallback = response(
        200,
        'offline',
        'https://example.test/app/golden-dice.html'
    );
    matchImplementation = async request =>
        request === './golden-dice.html' ? fallback : undefined;
    outcome = await navigate('/app/unavailable', new Error('offline'));
    assert.equal(outcome.result, fallback);
}

// M1 — i timer FX schedulati non devono appendere figli a un contenitore già
// rimosso: un nuovo tiro richiama clearFxContainer(), ma le callback in
// differita restavano vive per ~4s a popolare un nodo orfano.
function testFxHelpersSkipDetachedContainer() {
    const source = section(html, 'function spawnFxFlame(', 'function startEffectSequence(effect)');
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
// lista ricompare filtrata senza motivo apparente.
function testPresetSearchResetsOnOpen() {
    const source = section(html, 'function isModalOverlayId(id)', 'function closeModal(overlayId)');
    let inputEvents = 0;
    const input = {
        value: 'fuoco',
        dispatchEvent(event) { if (event && event.type === 'input') inputEvents += 1; }
    };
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
        Event: class { constructor(type) { this.type = type; } }
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.show = showModal;`, context);

    context.show('overlayMagia');
    assert.equal(input.value, '', 'search must be cleared when the overlay opens');
    assert.equal(inputEvents, 1, 'filter must be reapplied after clearing');

    inputEvents = 0;
    context.show('overlayMagia');
    assert.equal(inputEvents, 0, 'an already empty search must not fire events');
}

// M3 — un solo toast per volta: crit/fumble e conferme arrivavano sovrapposti.
function testToastIsReplacedNotStacked() {
    const source = section(html, 'let activeToast = null;', 'function vibrateCrit(');
    let pending = null;
    const body = [];
    const context = {
        document: {
            createElement: () => ({
                className: '',
                textContent: '',
                remove() {
                    const index = body.indexOf(this);
                    if (index >= 0) body.splice(index, 1);
                }
            }),
            body: { appendChild(node) { body.push(node); } }
        },
        setTimeout(callback) { pending = callback; return 1; },
        clearTimeout() { pending = null; }
    };
    vm.createContext(context);
    vm.runInContext(`${source}; this.toast = showToast;`, context);

    context.toast('crit20');
    context.toast('favAdded');
    assert.equal(body.length, 1, 'only one toast may be visible');
    assert.equal(body[0].textContent, 'favAdded', 'the newest message wins');

    pending();
    assert.equal(body.length, 0, 'the toast disappears once its timer fires');

    context.toast('afterTimeout');
    assert.equal(body.length, 1, 'a new toast works after the previous expired');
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
    testWeaponsAndTotals();
    testPresetRendering();
    testRerollProvenance();
    testSpellRerollUsesCurrentScaling();
    testQuantityControls();
    testPresetSelectionWhileRolling();
    testAccessibilityAndMotion();
    testTitleSparkAnimation();
    testNoPostRollCooldown();
    testMultiDiceCollapse();
    testReviewFixes();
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
