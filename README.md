# Tonic — Minimalist Relative Ear Training

A minimalist, zero-dependency web app for training **functional relative pitch** and **melodic transcription** through real musical phrases.

## Features
- **9-level progressive ladder**:
  1. **Find Home (`1`)** — extractive listening over a pure tonic drone (supports one, several, or **No 1s**)
  2. **Melodic Contour** — drag dots directly on the touch canvas with magnetic snap to neighbors (`↑`, `→`, `↓`) and tap Dot 1 to hear the starting pitch
  3. **Home vs. Open (`1 · 5`)** — isolate the core tonic/dominant contrast (grounded period `1` vs. suspended question `5`) over a pure `1` drone
  4. **Core Pillars (`1 · 3 · 5`)** — unified constructive canvas: optionally sketch contour, pin `1` with a dashed horizon line, and fill `1 / 3 / 5` in any order
  5. **Pentachord (`1–5`)** — add stepwise pulls (`2`, `4`) on the unified constructive canvas
  6. **Full Major (`1–7`)** — full major scale with ghost contour comparison and stepwise resolution feedback on misses (`5 → 4 → 3 → 2 → 1`)
  7. **Root + Ear (No Drone)** — same unified constructive canvas with an optional **`Check 1`** pill to confirm your Home anchor before filling the rest
  8. **Minor Core (`1–5` over Drone)** — internalize dark `♭3` in do-based minor (`1, 2, ♭3, 4, 5`)
  9. **Full Natural Minor (`1–♭7`)** — unassisted longer minor melodies with tender `♭6`, modal `♭7`, and optional **`Check 1`** helper
- **130 Curated Familiar Tunes & Adaptive Fresh Phrases**: Automatically interleaves familiar tunes and newly generated phrases (60% familiar early on to anchor scale-degree colors, shifting to 55% fresh once mastery hits 60%+) with gentle adaptive re-exposure on degrees you miss most.
- **Comparative Post-Check Listening**: Side-by-side **Hear Yours** vs **Hear Actual** playback, clickable pitch-contour dots, and step-by-step **Resolve → `1`** feedback.
- **Audiation & Key Control**: Toggle `Title` on familiar tunes to audiate before listening, and lock or randomize the key per round.
- **Interactive Degree Guide**: Audition any scale degree over a reference drone, inspect your focus areas, and use `1–7` keyboard shortcuts.
- **Tactile iPhone-First UI**: Double-tap zoom disabled (`touch-action: manipulation` + rapid-tap guard), a clean **Main Menu** combining Progress KPIs (with expandable 20-round trend & ear profile) and the 8-level chooser grid, zero UI explanation clutter or `<kbd>` badges, a **4 + 3** mobile scale-degree pad, and a persistent **right-thumb bottom dock** (`Play` + `Check` / `Next →`).
- **Warm Web Audio Engine**: Felt-piano synthesis, breathing tonic drone, loop mode, and tempo control (`0.75×`, `1.0×`, `1.2×`).

## Local Development
```bash
npm run dev   # starts local server on http://localhost:4173
npm test      # runs Node unit tests for theory, levels, melodies, generator, and progress
```
