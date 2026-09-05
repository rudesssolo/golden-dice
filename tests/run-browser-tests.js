'use strict';

// Optional browser regressions; the main suite remains dependency-free.
// Supply an external playwright-core installation through PLAYWRIGHT_MODULE
// and a browser binary through PLAYWRIGHT_CHROMIUM_EXECUTABLE when needed.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');

const root = path.resolve(__dirname, '..');
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'golden-dice-browser-'));
const shellFiles = [
    'index.html', 'golden-dice.html', 'service-worker.js', 'manifest.webmanifest',
    'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
    'fonts/medievalsharp-latin.woff2', 'fonts/cinzel-latin.woff2'
];
const contentTypes = {
    '.html': 'text/html', '.js': 'application/javascript',
    '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.png': 'image/png'
};
let version = 1;
const server = http.createServer((request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    response.setHeader('Cache-Control', 'no-store');
    if (pathname === '/previous.html') {
        response.setHeader('Content-Type', 'text/html');
        response.end('<title>Previous page</title><a href="/golden-dice.html">Open app</a>');
        return;
    }
    const file = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (!shellFiles.includes(file)) {
        response.writeHead(404).end('Not found');
        return;
    }
    let content = fs.readFileSync(path.join(root, file));
    if (file === 'service-worker.js') {
        // Change the served revision in memory, never the working tree.
        content = content.toString().replace("const APP_SHELL_REVISION = '",
            "const APP_SHELL_REVISION = 'browser-test-" + version + '-');
    } else if (file === 'golden-dice.html') {
        content = content.toString().replace('<body>', '<body data-test-version="' + version + '">');
    }
    response.setHeader('Content-Type', contentTypes[path.extname(file)]);
    response.end(content);
});

async function roll(page, action, argument) {
    await page.evaluate(action, argument);
    await page.waitForFunction(() => !isRolling);
}

async function closeModal(page, id) {
    await page.locator('#' + id + ' .preset-close').click();
    await page.waitForSelector('#' + id + '.open', { state: 'hidden' });
}

async function main() {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const appUrl = origin + '/golden-dice.html';
    let browser;
    try {
        browser = await chromium.launch({
            ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
                ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
            args: JSON.parse(process.env.PLAYWRIGHT_CHROMIUM_ARGS || '[]')
        });
        const context = await browser.newContext({
            viewport: { width: 390, height: 844 }, reducedMotion: 'reduce'
        });
        context.setDefaultTimeout(15000);
        context.setDefaultNavigationTimeout(15000);
        const errors = [];
        context.on('page', page => {
            page.on('pageerror', error => { errors.push(String(error)); console.error(error); });
            page.on('console', message => {
                if (message.type() === 'error') errors.push(message.text());
            });
        });

        const filePage = await context.newPage();
        await filePage.goto(pathToFileURL(path.join(root, 'golden-dice.html')).href);
        await filePage.click('.settings-icon');
        const alert = filePage.waitForEvent('dialog').then(async dialog => {
            assert.match(dialog.message(), /HTTPS/);
            await dialog.dismiss();
        });
        await Promise.all([filePage.click('#installAppBtn'), alert]);
        await filePage.close();
        console.log('Passed: installation guidance for file URLs');

        const page = await context.newPage();
        await page.goto(origin + '/previous.html');
        await page.click('a');
        await page.waitForFunction(() => navigator.serviceWorker.controller && serviceWorkerRegistration);
        await page.click('.dice-btn.magia');
        await page.locator('#overlayMagia .preset-close').dblclick({ delay: 0 });
        await page.waitForTimeout(150); // Allow both queued history traversals to settle.
        assert.equal(page.url(), appUrl, 'double close must not leave the application');
        assert.equal(await page.locator('.preset-overlay.open').count(), 0);
        await page.goForward();
        await page.waitForSelector('#overlayMagia.open');
        await closeModal(page, 'overlayMagia');
        assert.equal(await page.evaluate(() => document.activeElement.classList.contains('magia')), true);
        console.log('Passed: modal close, Back, Forward and focus');

        // Translation still updates the initial prompt, but never overwrites a roll.
        await page.evaluate(() => setLanguage('it'));
        assert.equal(await page.locator('#diceLabel').textContent(), 'Scegli un dado');
        await page.evaluate(() => setLanguage('en'));
        await roll(page, () => rollSpellPreset('fireball', { slotLevel: 6 }));
        const resultLabel = await page.locator('#diceLabel').textContent();
        const frozenRoll = await page.evaluate(() => lastRoll);
        assert.match(resultLabel, /Fireball.*level 6 slot.*11d6/);
        await page.click('.dice-btn.magia');
        await page.locator('#overlayMagiaPanel [data-preset-id="fireball"] .p-fav').click();
        await closeModal(page, 'overlayMagia');
        await page.click('.mod-fav-btn');
        assert.equal(await page.locator('#diceLabel').textContent(), resultLabel);
        await page.locator('#overlayFavoritesPanel [data-preset-id="fireball"] .p-fav').click();
        await closeModal(page, 'overlayFavorites');
        await page.click('.dice-btn.magia');
        const star = page.locator('#overlayMagiaPanel [data-preset-id="fireball"] .p-fav');
        assert.equal(await star.textContent(), '☆');
        assert.equal(await star.getAttribute('aria-pressed'), 'false');
        assert.match(await star.getAttribute('aria-label'), /Add Fireball/);
        await closeModal(page, 'overlayMagia');
        await page.evaluate(() => { setLanguage('it'); setHaptic(false); clearHistory(); });
        assert.equal(await page.locator('#diceLabel').textContent(), resultLabel);
        assert.deepEqual(await page.evaluate(() => lastRoll), frozenRoll);
        await page.evaluate(() => setLanguage('en'));

        // Exercise actual keyboard events, including a second consecutive reroll.
        console.log('Passed: result preservation and removal of the last favorite');
        for (const [name, action] of [
            ['single', () => rollDice(6, 1)],
            ['multiple', () => rollDice(6, 3)],
            ['formula', () => rollSpellPreset('iceStorm')],
            ['advantage', () => rollAdvantage()],
            ['disadvantage', () => rollDisadvantage()]
        ]) {
            await roll(page, action);
            await page.locator('#diceDisplay').focus();
            const before = await page.locator('.history-item').count();
            for (let count = 1; count <= 2; count++) {
                await page.keyboard.press('Enter');
                await page.waitForFunction(() => !isRolling);
                assert.equal(await page.evaluate(() => document.activeElement.id), 'diceDisplay', name);
                assert.equal(await page.locator('.history-item').count(), before + count, name);
            }
        }
        console.log('Passed: consecutive keyboard rerolls');

        // A newly focused control, or a dialog opened during a roll, wins.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await page.locator('#diceDisplay').focus();
        await page.evaluate(() => { rollDice(6, 3); document.querySelector('#modifier').focus(); });
        await page.waitForFunction(() => !isRolling);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'modifier');
        await page.locator('#diceDisplay').focus();
        await page.evaluate(() => { rollDice(6, 3); openModal('overlaySettings'); });
        await page.waitForFunction(() => !isRolling);
        assert.equal(await page.evaluate(() => document.querySelector('#overlaySettings').contains(document.activeElement)), true);
        await closeModal(page, 'overlaySettings');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        console.log('Passed: focus changes during a roll');

        // All text must be reachable, including both ends of long spell results.
        for (const width of [320, 390]) {
            await page.setViewportSize({ width, height: 844 });
            await roll(page, () => rollSpellPreset('scorchingRay', { slotLevel: 9 }));
            const bounds = await page.evaluate(() => {
                const range = document.createRange();
                range.selectNodeContents(label);
                label.scrollTop = 0;
                const top = range.getBoundingClientRect().top;
                const box = label.getBoundingClientRect();
                label.scrollTop = label.scrollHeight;
                const bottom = range.getBoundingClientRect().bottom;
                label.scrollTop = 0;
                return { top, bottom, boxTop: box.top, boxBottom: box.bottom };
            });
            assert.ok(bounds.top >= bounds.boxTop, JSON.stringify(bounds));
            assert.ok(bounds.bottom <= bounds.boxBottom + 1, JSON.stringify(bounds));
        }
        await page.screenshot({ path: path.join(artifacts, 'long-result.png') });
        await roll(page, () => rollDice(6));
        assert.equal(await page.locator('#diceLabel').evaluate(el => el.scrollTop), 0);

        await page.click('.dice-btn.magia');
        await page.locator('#overlayMagiaPanel [data-preset-id="fireball"] .preset-roll').click();
        await page.locator('#spellCastSlot').selectOption('6');
        assert.equal(await page.locator('#spellCastFormula').textContent(), '11d6');
        for (const selector of ['#spellCastFormula', '#spellCastRoll']) {
            assert.equal(await page.locator(selector).evaluate(el => getComputedStyle(el).color), 'rgb(240, 192, 64)');
        }
        await page.screenshot({ path: path.join(artifacts, 'cast-configurator.png') });
        await page.click('#spellCastRoll');
        await page.waitForFunction(() => !isRolling);
        assert.equal(await page.evaluate(() => lastRoll.slotLevel), 6);
        console.log('Passed: long results and spell cast configurator');

        const spellIds = await page.evaluate(() => SPELLS.map(spell => spell.id));
        for (const id of spellIds) {
            await roll(page, id => rollSpellPreset(id, { slotLevel: 9, upcastDamageType: 'radiant' }), id);
            assert.equal(await page.evaluate(() => lastRoll.spellId), id);
        }
        // Check normal animation cleanup and visual styles as well as reduced motion.
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        for (const id of ['fireBolt', 'rayOfFrost', 'fireball', 'scorchingRay', 'iceStorm', 'meteorSwarm']) {
            await roll(page, id => rollSpellPreset(id, { slotLevel: 9 }), id);
            assert.equal(await page.locator('.dice-multi-container, .dice-split-container').count(), 0);
        }
        await roll(page, () => rollDice(6, 1));
        assert.equal(await page.locator('#diceDisplay .fx-container').count(), 0);
        assert.equal(await page.locator('#diceNumber').evaluate(el => getComputedStyle(el).color), 'rgb(61, 40, 16)');
        assert.equal(await page.locator('#diceDisplay').evaluate(el => getComputedStyle(el, '::after').animationName), 'glintFlash');
        for (const layer of ['die-base', 'die-shade', 'die-rim', 'die-sweep']) {
            assert.equal(await page.locator('#diceShape .' + layer).count(), 1);
        }
        assert.match(await page.locator('#diceShape .die-base rect').evaluate(el => getComputedStyle(el).fill), /goldGrad-d6/);
        console.log('Passed: all spell presets, animated rolls and visual cleanup');

        // A real worker update: both tabs show the notice, each reload needs consent.
        const second = await context.newPage();
        await second.goto(appUrl);
        await second.waitForFunction(() => serviceWorkerRegistration && navigator.serviceWorker.controller);
        version = 2;
        await page.evaluate(() => serviceWorkerRegistration.update());
        await Promise.all([
            page.waitForSelector('#updateNotice:not([hidden])'),
            second.waitForSelector('#updateNotice:not([hidden])')
        ]);
        await page.click('#updateNowBtn');
        await page.waitForFunction(() => document.body.dataset.testVersion === '2');
        await second.waitForFunction(() => waitingServiceWorker === navigator.serviceWorker.controller);
        assert.equal(await second.locator('body').getAttribute('data-test-version'), '1');
        await second.click('#updateNowBtn');
        await second.waitForFunction(() => document.body.dataset.testVersion === '2');
        assert.equal(await second.locator('#updateNotice').isVisible(), false);
        await second.close();
        await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
        await context.setOffline(true);
        await page.reload();
        assert.equal(await page.locator('body').getAttribute('data-test-version'), '2');
        assert.equal(await page.evaluate(() => SPELLS.length), spellIds.length);
        await roll(page, () => rollDice(20));
        assert.deepEqual(errors, []);
        console.log('Golden Dice browser regressions: all tests passed');
        console.log('Screenshots: ' + artifacts);
    } finally {
        if (browser) await browser.close();
        await new Promise(resolve => server.close(resolve));
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
