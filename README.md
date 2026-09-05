# 🎲 Golden Dice

> A dependency-free **Dungeons & Dragons** dice roller that works fully offline.
> English/Italian UI, mobile- and tablet-optimized, with animations, haptic feedback and roll history.

> 🇮🇹 [Versione italiana disponibile qui](README.it.md)

![Status](https://img.shields.io/badge/status-active-success)
![License](https://img.shields.io/badge/license-unspecified-lightgrey)
![Tech](https://img.shields.io/badge/HTML5-%23E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-%231572B6?logo=css3&logoColor=white)
![JS](https://img.shields.io/badge/JavaScript-vanilla-yellow?logo=javascript&logoColor=black)
![No build dependencies](https://img.shields.io/badge/no%20build%20dependencies-%F0%9F%94%A7-blue)

---

## ✨ Features

- **🎲 All standard D&D dice**: D4, D6, D8, D10, D12, D20, D100
- **🔢 Multi-die rolls**: roll 1 to 12 dice at once
- **➕ Modifier**: global bonus/penalty automatically applied
- **Advantage / Disadvantage**: two D20s, keep the higher or the lower
- **📜 History**: the last 30 rolls stay visible (most recent first)
- **✨ Spell presets**: Fire Bolt, Ray of Frost, Acid Splash, Magic Missile, Fireball, Lightning Bolt…
- **📈 Spell casting**: per-spell slot selection with a formula preview and session memory; cantrips use their base formula
- **👐 Versatile weapons**: choose the standard or two-handed damage die
- **⭐ Favorites**: star any spell or weapon card to add it to the Favorites panel, with 2 tabs (Spells / Weapons) and localStorage persistence
- **🎨 Visual effects**: distinct animations for fire, ice, acid, force, lightning, critical hits and fumbles
- **📱 Mobile-first**: no text selection, tap-optimized, no accidental zoom
- **📲 Installable app (PWA)**: Home Screen icon, offline use and a prompt whenever an update is available
- **💥 Haptic feedback** (vibration) on supported devices
- **🔌 No build dependencies**: no frameworks, no bundler, no `npm install`, no CDN. Fonts are bundled locally, so it works fully offline by just double-clicking the file.
- **🌍 Language switch**: English (default) and Italian — switchable from the ⚙️ Settings panel. Choice is persisted in `localStorage`.

---

## 🚀 How to use

Online version:

- GitLab Pages: **https://golden-dice-9d4cfe.gitlab.io/**

### On a PC
Just open the `golden-dice.html` file with any modern browser (Chrome, Firefox, Edge, Safari).

```bash
# Optional: serve it via a simple local web server
python3 -m http.server 8000
# then open http://localhost:8000/golden-dice.html
```

### On a smartphone / tablet
1. Publish the folder to a static host over HTTPS.
2. Open `golden-dice.html` on the phone.
3. Open **⚙️ Settings → Install app**.
4. On iPhone/iPad, use Safari and choose **Share → Add to Home Screen**.

> 💡 After the first visit, the app works offline. Opening the `.html` file
> directly still works, but browsers only allow PWA installation over HTTPS
> (or `localhost` during development).

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| Markup | Semantic HTML5 |
| Styling | Pure CSS3 (CSS variables, animations, gradients, flexbox) |
| Logic | Vanilla JavaScript (ES6+), no libraries |
| Build | ❌ Not required |
| Assets | Inline SVG, emoji, and self-hosted WOFF2 fonts |

**No frameworks, bundler, build dependencies, or third-party CDNs.** Fonts are bundled locally and cached with the application shell. All application logic lives in a single HTML file.

Run the regression suite with:

```bash
node tests/run-tests.js
```

The suite executes behavioral checks for dice logic, rendered preset cards,
accessibility regressions, and service-worker caching. When an application-shell
asset changes, update the revision embedded in `service-worker.js`; the suite
will fail until it matches the current asset digest.

The optional browser suite covers real keyboard focus, modal history, long
results, spell casting and PWA updates across two tabs. It requires
`playwright-core` and Chromium installed separately; it adds no app dependencies:

```bash
PLAYWRIGHT_MODULE=/path/to/playwright-core \
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/path/to/chromium \
node tests/run-browser-tests.js
```

Omit `PLAYWRIGHT_MODULE` if Node can already resolve `playwright-core`. Browser
launch arguments can be supplied as a JSON array in `PLAYWRIGHT_CHROMIUM_ARGS`.
The suite serves a temporary local site, simulates updates in memory and prints
the temporary directory containing its screenshots.

---

## 📂 Repository structure

```
golden-dice/
├── index.html             ← GitHub Pages entry point
├── golden-dice.html       ← the app (open this in a browser)
├── manifest.webmanifest   ← installed app name, colors and icons
├── service-worker.js      ← PWA offline cache
├── tests/run-tests.js     ← zero-dependency regression suite
├── tests/run-browser-tests.js ← optional Chromium integration suite
├── icons/                 ← Android and Apple icons
├── README.md              ← this file (English)
├── README.it.md           ← Italian version
└── .gitignore
```

---

## 🎮 Quick-start guide

| Action | What to do |
|---|---|
| Single D20 roll | Tap the **D20** button |
| 3D6 with +2 | Set **×3** and **mod +2**, then tap **D6** |
| Roll with advantage | Tap **Advantage** (rolls 2d20, keeps the higher) |
| Roll with disadvantage | Tap **Disadvantage** (rolls 2d20, keeps the lower) |
| Fireball (8d6) | Tap **✨ Spells** → **Fireball** |
| Longsword with mod | Tap **⚔️ Weapons** → **Longsword** (uses the global mod) |
| Clear history | Tap **🗑️ Clear** at the bottom |

---

## 🤝 Contributing

Suggestions and improvements are welcome! Open an **issue** or a **pull request** right here on GitHub.

Ideas for future contributions:
- [ ] Roll sounds (optional, toggleable)
- [ ] Saveable composite rolls (e.g. "Longsword Attack +5")
- [ ] Light / dark mode toggle
- [ ] Export history as JSON / markdown
- [ ] Internationalization (i18n) in other languages

---

## 📝 Notes

- This is a personal project born for use at the gaming table, not a production webapp.
- The file is intentionally **monolithic**: no build, no setup, no surprises.
- Animations are purely cosmetic and honor `prefers-reduced-motion` when the system requests it.

---

<div align="center">

**Good rolls, and may the crit be with you!** 🎲✨

</div>
