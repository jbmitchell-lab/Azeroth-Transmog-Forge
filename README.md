# Azeroth Transmog Forge & 3D Dressing Room Engine

An intelligent, data-grounded World of Warcraft transmog web application built with React, TypeScript, Vite, and Three.js / React Three Fiber. Enter any natural-language transmog request (e.g. *"create a lightning themed transmog for my dark iron elemental shaman"*) to synthesize multiple strategic outfit concepts with verified Blizzard Item IDs, model fidelity scoring, historical availability audits, direct Wowhead 3D Dressing Room URLs, and a live WebGL 3D character sandbox.

## Core Capabilities

- **Three Strategic Approaches (Optionality)**:
  1. **Mixed-Source Custom (Original)** — Blends high-polygon gear across 4+ distinct expansions, raids, PvP seasons, and racial heritage sets.
  2. **Curated Masterpiece (Mixed / Partial Hybrid)** — Anchors a commanding 2–3 piece set silhouette and blends external high-fidelity pieces around it.
  3. **Iconic Full-Tier / Ensemble** — Unlocked *if and only if* a world-class, undeniable thematic tier set matches the requested class and theme (e.g., *Regalia of the Skybreaker (Mythic)* or *Vindictive Gladiator's Ringmail* for a lightning Shaman), flagged with historical/full-ensemble notes. Omitted cleanly when no single unified tier meets the threshold.
- **Model Fidelity & Pixel Density Scoring** — Weights modern high-polygon eras (Legion through *The War Within* and *Midnight*) highest and flags outdated low-resolution textures with active modern replacements.
- **Historical Availability Audit** — Categorizes every piece as **Obtainable Now** (boss, difficulty, drop rate, or vendor), **Seasonal / Limited** (Primal Storms, Mage Tower, Stormrider cosmetics), or **Legacy / Unobtainable** (paired with 1-click active modern high-poly swaps).
- **Dual-Mode Prompt Grounding (General + Live Armory Character Base)** — Automatically detects character + server references validated against official US/EU WoW realms (e.g., *"Tugwater on Moon Guard"* or *"Tugwater-MoonGuard"*) and resolves race, gender, class, active spec, faction, portrait, and equipped weapon layout via Raider.IO's public API, while keeping general prompts instant and zero-latency with realm-name stripping so realms like *Frostmourne* or *Blackrock* never bias theme detection.
- **Direct 3D Wowhead Integration** — Encodes multi-item `https://www.wowhead.com/dressing-room#s...` URLs using Wowhead's v9 base-58 hash format with exact Blizzard `race`, `gender`, and `class` parameters (e.g., `race=34&gender=0&class=7` for male Dark Iron Dwarf Shaman), plus copyable in-game `/run` Dressing Room macros and Reddit/Discord Markdown tables.
- **Interactive 3D WebGL Sandbox** — React Three Fiber viewport featuring race-proportioned silhouettes, sculpted per-slot armor meshes, clickable 3D M2 attachment node callouts, camera framing presets, stance animations, and theme-reactive elemental particle & branching lightning FX.
- **Optional Gemini API Mode (BYOK)** — Works out-of-the-box offline with the built-in verified DBC catalog engine, or optionally accepts a Gemini API key in Settings to layer grounded `gemini-2.5-flash` art-direction critiques on top of verified Item IDs.

## Running Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

See [Visual outfit generation](VISUAL-GENERATION.md) for quality modes and evaluation commands.
