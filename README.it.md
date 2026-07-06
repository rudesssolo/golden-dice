# 🎲 Golden Dice

> 🇬🇧 [English version available here](README.md)

> Lanciatore di dadi per Dungeons & Dragons, **completamente offline**, in un singolo file HTML.
> Interfaccia in italiano, ottimizzata per mobile e tablet, con animazioni, effetti sonori tattili e cronologia dei tiri.

![Stato](https://img.shields.io/badge/stato-attivo-success)
![Licenza](https://img.shields.io/badge/licenza-non%20specificata-lightgrey)
![Tecnologia](https://img.shields.io/badge/HTML5-%23E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-%231572B6?logo=css3&logoColor=white)
![JS](https://img.shields.io/badge/JavaScript-vanilla-yellow?logo=javascript&logoColor=black)
![Nessuna dipendenza](https://img.shields.io/badge/zero%20dipendenze-%F0%9F%94%A7-blue)

---

## ✨ Caratteristiche

- **🎲 Tutti i dadi standard D&D**: D4, D6, D8, D10, D12, D20, D100
- **🔢 Tiri multipli**: da 1 a 10 dadi contemporaneamente
- **➕ Modificatore**: bonus/malus globale applicato automaticamente
- **⭐ Vantaggio / 💀 Svantaggio**: due D20, viene preso il migliore o il peggiore
- **📜 Cronologia**: gli ultimi 30 tiri restano visibili (in ordine di tempo)
- **✨ Preset Magia**: Dardo di Fuoco, Raggio di Gelo, Fiotto Acido, Dardo Incantato, Palla di Fuoco, Fulmine…
- **⚔️ Preset Armi**: melee (Pugnale, Randello, Martello, Spada Lunga, Ascia a Due Mani) e a distanza (Arco Corto/Lungo, Balestra)
- **🎨 Effetti visivi**: animazioni diverse per fuoco, ghiaccio, acido, forza, fulmine, colpi critici e fallimenti
- **📱 Mobile-first**: nessuna selezione testo, tap-ottimizzato, niente zoom accidentale
- **💥 Feedback aptico** (vibrazione) su dispositivi supportati
- **🔌 Zero dipendenze**: nessun framework, nessun CDN, nessun `npm install`. Funziona anche aprendo il file con un doppio click.
- **🌍 Switch lingua**: inglese (predefinito) e italiano — selezionabili dal pannello ⚙️ Impostazioni. La scelta viene ricordata in `localStorage`.

---

## 🚀 Come si usa

### Sul PC
Basta aprire il file `dnd-dice-latest.html` con un browser moderno (Chrome, Firefox, Edge, Safari).

```bash
# Opzionale: servilo con un semplice web server locale
python3 -m http.server 8000
# poi apri http://localhost:8000/dnd-dice-latest.html
```

### Su smartphone / tablet
1. Trasferisci il file `.html` sul dispositivo (es. via cavo USB, cloud, o e-mail a se stessi)
2. Aprilo con il browser (Chrome / Safari)
3. (Opzionale) Aggiungilo alla schermata Home per averlo come "app"

> 💡 Nessuna connessione internet richiesta dopo l'apertura.

---

## 🛠️ Stack tecnico

| Layer | Tecnologia |
|---|---|
| Markup | HTML5 semantico |
| Stile | CSS3 puro (variabili CSS, animazioni, gradient, flexbox) |
| Logica | JavaScript vanilla (ES6+), nessuna libreria |
| Build | ❌ Non necessario |
| Asset | SVG inline, emoji, niente file esterni |

**Nessuna dipendenza, nessun bundler, nessun `node_modules`.** Tutto il codice sta in un unico file.

---

## 📂 Struttura del repository

```
dnd-dice/
├── dnd-dice-latest.html   ← versione corrente (usa questa)
├── README.md              ← questo file
├── .gitignore
└── .old-versions/         ← storico delle iterazioni precedenti
    ├── dnd-dice-v0.1.html
    ├── dnd-dice-v0.2.html
    └── dnd-dice-v0.3.html
```

La cartella `.old-versions/` è **conservata intenzionalmente**: permette di vedere l'evoluzione del progetto e di recuperare versioni precedenti se serve.

---

## 🕒 Cronologia versioni

| Versione | Data approssimativa | Note |
|---|---|---|
| **v0.1** | Lug 2025 | Prima release: dadi base, vantaggio/svantaggio, cronologia |
| **v0.2** | Lug 2025 | Aggiunti preset Magia e Armi, effetti visivi |
| **v0.3** | Lug 2025 | Refactor del roll D20 (vantaggio/svantaggio) |
| **latest** | Lug 2025 | Versione corrente con UI rifinita e bugfix |

---

## 🎮 Guida rapida ai tiri

| Azione | Cosa fare |
|---|---|
| Tiro singolo D20 | Tocca il pulsante **D20** |
| 3D6 con +2 | Imposta **×3** e **mod +2**, poi tocca **D6** |
| Tiro con vantaggio | Tocca **⭐ Vantaggio** (tira 2d20, tiene il migliore) |
| Tiro con svantaggio | Tocca **💀 Svantaggio** (tira 2d20, tiene il peggiore) |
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
