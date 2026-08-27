'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'golden-dice.html'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'), 'utf8'));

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
    assert.match(serviceWorkerSource, /golden-dice-v7/);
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

async function main() {
    testSyntaxAndMetadata();
    testSpellDataAndScaling();
    testWeaponsAndTotals();
    testRerollProvenance();
    testAccessibilityAndMotion();
    testTitleSparkAnimation();
    testNoPostRollCooldown();
    testMultiDiceCollapse();
    testReviewFixes();
    testHapticPreference();
    testHapticToggleReducedMotion();
    testInstallSuccessNotification();
    testPwaUpdateConsent();
    await testServiceWorker();
    console.log('Golden Dice regression suite: all tests passed');
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
