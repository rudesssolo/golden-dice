---
name: verify
description: Verifica end-to-end di golden-dice.html con Playwright headless (screenshot + check computed-style)
---

# Verifica di golden-dice.html

App single-file, si apre via `file://` — nessuna build. La verifica si fa con
playwright-core + il Chromium headless già in cache.

## Setup (una volta per ambiente)

Il Chromium di Playwright è in `~/.cache/ms-playwright/chromium_headless_shell-<versione>/`
(scegliere la directory presente, es. `chromium_headless_shell-1234`).
Mancano due librerie di sistema (niente sudo): scaricarle ed estrarle localmente:

```bash
cd <scratchpad> && npm i playwright-core --no-audit --no-fund
mkdir -p libs && cd libs
apt-get download libnspr4 libnss3 libasound2t64
for f in *.deb; do dpkg -x "$f" extracted/; done
```

## Lancio

```js
const { chromium } = require('playwright-core');
const browser = await chromium.launch({
  executablePath: process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell'
});
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
await page.goto('file:///home/gmark/projects/golden-dice/golden-dice.html');
```

Eseguire con: `LD_LIBRARY_PATH=<scratchpad>/libs/extracted/usr/lib/x86_64-linux-gnu node verify.js`

## Flussi da guidare

- Tiro singolo: `page.click('.dice-btn.d6')` — shuffle ~840ms (14 tick × 60ms), poi il testo si ferma: nessun cooldown (il lock `LOCK_MS` è stato rimosso; `isRolling` si rilascia all'esito).
- Incantesimi: `.dice-btn.magia` poi `#overlayMagia .preset-card:nth-child(N)` (1=Fire Bolt, 8=Fireball 8d6).
- Armi: `.dice-btn.armi` poi `#overlayArmi .preset-card:has([data-i18n="weapon_longsword"])` (le chiavi i18n sono `weapon_<id>` con l'id camelCase dei dati; usare :has, NON nth-of-type: ci sono label di sezione tra le grid).
- Vantaggio: `.quick-btn.advantage` — reveal a ~1.1s, collasso a ~1.6s.
- Quantità: `#qtyBtn` poi `#overlayQty .preset-card:nth-child(N)`.
- Lingua: `.settings-icon` apre; per CHIUDERE cliccare lo sfondo `#overlaySettings` con position {x:10,y:10} (l'icona è sotto l'overlay).

## Cosa asserire

- Gradient generati: `metalGrad-<effetto>` nei defs + `#sweepGrad`; 3 layer `.die-base/.die-rim/.die-sweep` in ogni dado.
- Fill per-tipo: `getComputedStyle(base polygon).fill` → `url("#goldGrad-dN")` (oro) o `url("#metalGrad-<effetto>")` (spell/armi, anche durante il rolling).
- Cleanup: dopo un tiro con effetto, un tiro liscio deve tornare a goldGrad + numero `rgb(61, 40, 16)`.
- Glint: `getComputedStyle(display, '::after').animationName === 'glintFlash'` su `.result`.
- Raccogliere `page.on('pageerror')` e console error: devono essere zero.
- Nessun cooldown tra i tiri: attendere solo il termine dell'animazione (~0.9s singolo, ~1.9s multi) prima del tiro successivo — il guard `isRolling` blocca comunque le sovrapposizioni.
