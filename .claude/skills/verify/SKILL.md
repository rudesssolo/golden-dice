---
name: verify
description: Verifica end-to-end di golden-dice.html con Playwright headless (screenshot + check computed-style)
---

# Verifica di golden-dice.html

App single-file, si apre via `file://` — nessuna build. La verifica si fa con
playwright-core e un binario Chromium headless disponibile nell'ambiente.

## Suite automatizzata

`node tests/run-browser-tests.js` esegue le regressioni browser, inclusi focus,
cronologia delle modali, formule lunghe e aggiornamenti PWA fra due schede.
Impostare `PLAYWRIGHT_MODULE` al percorso di un'installazione esterna di
`playwright-core` se Node non la risolve, e `PLAYWRIGHT_CHROMIUM_EXECUTABLE` al
binario disponibile. `PLAYWRIGHT_CHROMIUM_ARGS` accetta un array JSON di argomenti
di lancio specifici dell'ambiente. La suite stampa la directory temporanea degli
screenshot; controllarli insieme all'esito delle asserzioni. Il server dei test
simula una nuova versione della PWA in memoria, senza cambiare i file dell'app.

## Setup (una volta per ambiente)

Il Chromium di Playwright può essere in
`~/.cache/ms-playwright/chromium_headless_shell-<versione>/`. Esportare il
percorso effettivo del binario come `PLAYWRIGHT_CHROMIUM_EXECUTABLE`; non
dipendere da una versione o da una home directory specifica.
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
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
if (!executablePath) throw new Error('Set PLAYWRIGHT_CHROMIUM_EXECUTABLE');
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 420, height: 900 } });
const appUrl = pathToFileURL(path.resolve(process.cwd(), 'golden-dice.html')).href;
await page.goto(appUrl);
```

Eseguire dalla root del repository con:
`PLAYWRIGHT_CHROMIUM_EXECUTABLE=<percorso-chromium> LD_LIBRARY_PATH=<scratchpad>/libs/extracted/usr/lib/x86_64-linux-gnu node <scratchpad>/verify.js`.

## Flussi da guidare

- Tiro singolo: `page.click('.dice-btn.d6')` — shuffle ~840ms (14 tick × 60ms), poi il testo si ferma: nessun cooldown (il lock `LOCK_MS` è stato rimosso; `isRolling` si rilascia all'esito).
- Incantesimi: `.dice-btn.magia` poi `[data-preset-kind="spell"][data-preset-id="fireball"] .preset-roll` (Fireball 8d6). Usare gli id dati stabili, non `:nth-child`, che riparte da 1 in ogni griglia di livello.
- Armi: `.dice-btn.armi` poi `#overlayArmi .preset-card:has([data-i18n="weapon_longsword"])` (le chiavi i18n sono `weapon_<id>` con l'id camelCase dei dati; usare :has, NON nth-of-type: ci sono label di sezione tra le grid).
- Vantaggio: `.quick-btn.advantage` — reveal a ~1.1s, collasso a ~1.6s.
- Quantità: `#qtyBtn` poi `[data-qty-option="8"]` per selezionare ×8.
- Lingua: `.settings-icon` apre; per CHIUDERE cliccare lo sfondo `#overlaySettings` con position {x:10,y:10} (l'icona è sotto l'overlay).

## Cosa asserire

- Gradient generati: `metalGrad-<effetto>` nei defs + `#sweepGrad`; 4 layer `.die-base/.die-shade/.die-rim/.die-sweep` in ogni dado.
- Fill per-tipo: `getComputedStyle(base polygon).fill` → `url("#goldGrad-dN")` (oro) o `url("#metalGrad-<effetto>")` (spell/armi, anche durante il rolling).
- Cleanup: dopo un tiro con effetto, un tiro liscio deve tornare a goldGrad + numero `rgb(61, 40, 16)`.
- Glint: `getComputedStyle(display, '::after').animationName === 'glintFlash'` su `.result`.
- Raccogliere `page.on('pageerror')` e console error: devono essere zero.
- Nessun cooldown tra i tiri: attendere solo il termine dell'animazione (~0.9s singolo, ~1.9s multi) prima del tiro successivo — il guard `isRolling` blocca comunque le sovrapposizioni.
