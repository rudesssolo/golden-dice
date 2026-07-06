# 🎲 Golden Dice

> A dice roller for **Dungeons & Dragons**, fully **offline**, in a single HTML file.
> English UI, mobile- and tablet-optimized, with animations, haptic feedback and roll history.

> 🇮🇹 [Versione italiana disponibile qui](README.it.md)

![Status](https://img.shields.io/badge/status-active-success)
![License](https://img.shields.io/badge/license-unspecified-lightgrey)
![Tech](https://img.shields.io/badge/HTML5-%23E34F26?logo=html5&logoColor=white)
![CSS3](https://img.shields.io/badge/CSS3-%231572B6?logo=css3&logoColor=white)
![JS](https://img.shields.io/badge/JavaScript-vanilla-yellow?logo=javascript&logoColor=black)
![No dependencies](https://img.shields.io/badge/zero%20dependencies-%F0%9F%94%A7-blue)

---

## ✨ Features

- **🎲 All standard D&D dice**: D4, D6, D8, D10, D12, D20, D100
- **🔢 Multi-die rolls**: roll 1 to 10 dice at once
- **➕ Modifier**: global bonus/penalty automatically applied
- **⭐ Advantage / 💀 Disadvantage**: two D20s, keep the higher or the lower
- **📜 History**: the last 30 rolls stay visible (most recent first)
- **✨ Spell presets**: Fire Bolt, Ray of Frost, Acid Splash, Magic Missile, Fireball, Lightning Bolt…
- **⚔️ Weapon presets**: melee (Dagger, Club, Warhammer, Longsword, Greataxe) and ranged (Shortbow, Longbow, Light Crossbow)
- **🎨 Visual effects**: distinct animations for fire, ice, acid, force, lightning, critical hits and fumbles
- **📱 Mobile-first**: no text selection, tap-optimized, no accidental zoom
- **💥 Haptic feedback** (vibration) on supported devices
- **🔌 Zero dependencies**: no frameworks, no CDN, no `npm install`. Works by just double-clicking the file.
- **🌍 Language switch**: English (default) and Italian — switchable from the ⚙️ Settings panel. Choice is persisted in `localStorage`.

---

## 🚀 How to use

### On a PC
Just open the `dnd-dice-latest.html` file with any modern browser (Chrome, Firefox, Edge, Safari).

```bash
# Optional: serve it via a simple local web server
python3 -m http.server 8000
# then open http://localhost:8000/dnd-dice-latest.html
```

### On a smartphone / tablet
1. Transfer the `.html` file to your device (USB cable, cloud, or email it to yourself)
2. Open it with your browser (Chrome / Safari)
3. (Optional) Add it to the Home Screen to use it like an "app"

> 💡 No internet connection required after opening.

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| Markup | Semantic HTML5 |
| Styling | Pure CSS3 (CSS variables, animations, gradients, flexbox) |
| Logic | Vanilla JavaScript (ES6+), no libraries |
| Build | ❌ Not required |
| Assets | Inline SVG, emoji, no external files |

**No dependencies, no bundler, no `node_modules`.** All the code lives in a single file.

---

## 📂 Repository structure

```
dnd-dice/
├── dnd-dice-latest.html   ← current version (use this one)
├── README.md              ← this file (English)
├── README.it.md           ← Italian version
├── .gitignore
└── .old-versions/         ← history of previous iterations
    ├── dnd-dice-v0.1.html
    ├── dnd-dice-v0.2.html
    └── dnd-dice-v0.3.html
```

The `.old-versions/` folder is **kept on purpose**: it lets you see the project's evolution and recover earlier versions if needed.

---

## 🕒 Version history

| Version | Approx. date | Notes |
|---|---|---|
| **v0.1** | Jul 2025 | First release: basic dice, advantage/disadvantage, history |
| **v0.2** | Jul 2025 | Added Spell and Weapon presets, visual effects |
| **v0.3** | Jul 2025 | Refactor of the D20 roll (advantage/disadvantage) |
| **latest** | Jul 2025 | Current version with refined UI and bugfixes |

---

## 🎮 Quick-start guide

| Action | What to do |
|---|---|
| Single D20 roll | Tap the **D20** button |
| 3D6 with +2 | Set **×3** and **mod +2**, then tap **D6** |
| Roll with advantage | Tap **⭐ Advantage** (rolls 2d20, keeps the higher) |
| Roll with disadvantage | Tap **💀 Disadvantage** (rolls 2d20, keeps the lower) |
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
