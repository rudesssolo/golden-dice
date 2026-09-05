# 🎲 Golden Dice

> 🇬🇧 [English version available here](README.md)

> Lanciatore di dadi per Dungeons & Dragons senza dipendenze e **completamente offline**.
> Interfaccia bilingue inglese/italiano, ottimizzata per mobile e tablet, con animazioni, feedback aptico e cronologia dei tiri.

![Stato](https://img.shields.io/badge/stato-attivo-success)
![Licenza](https://img.shields.io/badge/licenza-non%20specificata-lightgrey)
![Tecnologia](https://img.shields.io/badge/HTML5-%23E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-%231572B6?logo=css3&logoColor=white)
![JS](https://img.shields.io/badge/JavaScript-vanilla-yellow?logo=javascript&logoColor=black)
![Nessuna dipendenza di build](https://img.shields.io/badge/no%20build%20dependencies-%F0%9F%94%A7-blue)

---

## ✨ Caratteristiche

- **🎲 Tutti i dadi standard D&D**: D4, D6, D8, D10, D12, D20, D100
- **🔢 Tiri multipli**: da 1 a 12 dadi contemporaneamente
- **➕ Modificatore**: bonus/malus globale applicato automaticamente
- **Vantaggio / Svantaggio**: due D20, viene preso il migliore o il peggiore
- **📜 Cronologia**: gli ultimi 30 tiri restano visibili (in ordine di tempo)
- **✨ Preset Magia**: Dardo di Fuoco, Raggio di Gelo, Fiotto Acido, Dardo Incantato, Palla di Fuoco, Fulmine…
- **📈 Lancio incantesimi**: scelta dello slot per incantesimo con anteprima della formula e memoria di sessione; i trucchetti usano la formula base
- **👐 Armi versatili**: scelta tra dado standard e dado a due mani
- **⭐ Preferiti**: tocca ☆ su una card di incantesimo o arma per aggiungerla al pannello Preferiti (tab Incantesimi/Armi), persistenza in localStorage
- **🎨 Effetti visivi**: animazioni diverse per fuoco, ghiaccio, acido, forza, fulmine, colpi critici e fallimenti
- **📱 Mobile-first**: nessuna selezione testo, tap-ottimizzato, niente zoom accidentale
- **📲 Installabile come app (PWA)**: icona in Home, utilizzo offline e avviso quando è disponibile un aggiornamento
- **💥 Feedback aptico** (vibrazione) su dispositivi supportati
- **🔌 Nessuna dipendenza di build**: nessun framework, nessun bundler, nessun `npm install`, nessun CDN. I font sono inclusi localmente, quindi funziona completamente offline anche aprendo il file con un doppio click.
- **🌍 Switch lingua**: inglese (predefinito) e italiano — selezionabili dal pannello ⚙️ Impostazioni. La scelta viene ricordata in `localStorage`.

---

## 🚀 Come si usa

Versione online:

- GitLab Pages: **https://golden-dice-9d4cfe.gitlab.io/**

### Sul PC
Basta aprire il file `golden-dice.html` con un browser moderno (Chrome, Firefox, Edge, Safari).

```bash
# Opzionale: servilo con un semplice web server locale
python3 -m http.server 8000
# poi apri http://localhost:8000/golden-dice.html
```

### Su smartphone / tablet
1. Pubblica la cartella su un hosting statico con HTTPS.
2. Apri `golden-dice.html` dal telefono.
3. Apri **⚙️ Impostazioni → Installa app**.
4. Su iPhone/iPad, usa Safari e scegli **Condividi → Aggiungi alla schermata Home**.

> 💡 Dopo la prima visita l'app funziona offline. L'apertura diretta del file
> `.html` resta possibile, ma i browser consentono l'installazione PWA solo
> tramite HTTPS (oppure `localhost` durante lo sviluppo).

---

## 🛠️ Stack tecnico

| Layer | Tecnologia |
|---|---|
| Markup | HTML5 semantico |
| Stile | CSS3 puro (variabili CSS, animazioni, gradient, flexbox) |
| Logica | JavaScript vanilla (ES6+), nessuna libreria |
| Build | ❌ Non necessario |
| Asset | SVG inline, emoji e font WOFF2 inclusi nel repository |

**Nessun framework, bundler, dipendenza di build o CDN di terze parti.** I font sono inclusi localmente e memorizzati insieme alla shell dell’applicazione. Tutta la logica dell’app sta in un singolo file HTML.

Esegui la suite di regressione con:

```bash
node tests/run-tests.js
```

La suite esegue verifiche comportamentali sulla logica dei dadi, sulle card
preset renderizzate, sull’accessibilità e sulla cache del service worker. Quando
cambia un asset della shell applicativa, aggiorna la revisione incorporata in
`service-worker.js`: la suite fallirà finché non corrisponderà al digest corrente.

La suite browser opzionale verifica focus da tastiera, cronologia delle modali,
risultati lunghi, lancio incantesimi e aggiornamenti PWA con due schede. Richiede
`playwright-core` e Chromium installati separatamente; non aggiunge dipendenze all’app:

```bash
PLAYWRIGHT_MODULE=/percorso/di/playwright-core \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/percorso/di/chromium \
node tests/run-browser-tests.js
```

Ometti `PLAYWRIGHT_MODULE` se Node può già risolvere `playwright-core`. Puoi passare
argomenti al browser come array JSON in `PLAYWRIGHT_CHROMIUM_ARGS`. La suite avvia
un sito locale temporaneo, simula gli aggiornamenti in memoria e stampa la
directory temporanea che contiene gli screenshot.

---

## 📂 Struttura del repository

```
golden-dice/
├── index.html             ← ingresso per GitHub Pages
├── golden-dice.html       ← l'app (apri questo file in un browser)
├── manifest.webmanifest   ← nome, colori e icone dell'app installata
├── service-worker.js      ← cache offline della PWA
├── tests/run-tests.js     ← suite di regressione senza dipendenze
├── tests/run-browser-tests.js ← suite opzionale di integrazione Chromium
├── icons/                 ← icone Android e Apple
├── README.md              ← versione inglese di questo file
├── README.it.md           ← questo file
└── .gitignore
```

---

## 🎮 Guida rapida ai tiri

| Azione | Cosa fare |
|---|---|
| Tiro singolo D20 | Tocca il pulsante **D20** |
| 3D6 con +2 | Imposta **×3** e **mod +2**, poi tocca **D6** |
| Tiro con vantaggio | Tocca **Vantaggio** (tira 2d20, tiene il migliore) |
| Tiro con svantaggio | Tocca **Svantaggio** (tira 2d20, tiene il peggiore) |
| Palla di Fuoco (8d6) | Tocca **✨ Magia** → **Palla di Fuoco** |
| Spada Lunga con mod | Tocca **⚔️ Armi** → **Spada Lunga** (usa il mod globale) |
| Svuotare cronologia | Tocca **🗑️ Svuota** in basso |

---

## 🤝 Contribuire

Suggerimenti e miglioramenti sono benvenuti! Apri una **issue** o una **pull request** direttamente su GitHub.

Idee per contributi futuri:
- [ ] Suoni di tiro (opzionali, disattivabili)
- [ ] Tiri composti salvabili (es. "Attacco con Spada Lunga +5")
- [ ] Tema chiaro / dark mode toggle
- [ ] Esportazione cronologia in JSON / markdown
- [ ] Internazionalizzazione (i18n) in altre lingue

---

## 📝 Note

- Questo è un progetto personale nato per uso al tavolo da gioco, non una webapp di produzione.
- Il file è volutamente **monolitico**: niente build, niente setup, niente sorprese.
- Le animazioni sono puramente cosmetiche e si appoggiano a `prefers-reduced-motion` quando il sistema lo richiede.

---

<div align="center">

**Buon tiro, e che il critico sia con te!** 🎲✨

</div>
