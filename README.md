# Tonic — Minimalist Relative Ear Training

A minimalist, zero-dependency web app for training **functional relative pitch** and **melodic transcription** through real musical phrases.

## Features
- **8-level progressive ladder**:
  1. **Find Home (`1`)** — extractive listening over a tonic drone (supports one, several, or **No 1s in melody**)
  2. **Melodic Contour** — map pitch direction (`↑`, `→`, `↓`) with live SVG contour drawing and clickable starting pitch anchor
  3. **Core Pillars (`1 · 3 · 5`)** — transcribe tonic-triad melodies
  4. **Pentachord (`1–5`)** — add stepwise pulls (`2`, `4`)
  5. **Full Major (`1–7`)** — full major scale with resolution feedback on misses
  6. **Root First, Then Transcribe** — no drone; infer `1` unassisted, lock it, and transcribe the remaining degrees
  7. **Minor Core (`1–5` over Drone)** — internalize dark `♭3` in do-based minor (`1, 2, ♭3, 4, 5`)
  8. **Full Natural Minor (`1–♭7`)** — unassisted longer minor melodies with tender `♭6` and modal `♭7`
- **118 Curated Familiar Tunes & Adaptive Fresh Phrases**: Toggle between `Familiar`, `Mixed`, and `Fresh` phrases, with subtle adaptive re-exposure on scale degrees you miss most.
- **Comparative Post-Check Listening**: Side-by-side **Hear Yours** vs **Hear Actual** playback, clickable pitch-contour dots, and step-by-step **Resolve → `1`** feedback.
- **Audiation & Key Control**: Toggle `Title: Hidden` / `Title: Shown` on familiar tunes to audiate before listening, and lock or randomize the key per round.
- **Interactive Degree Guide**: Audition any scale degree over a reference drone, inspect your focus areas, and use `1–7` keyboard shortcuts.
- **Two-Layer Progress Monitor (`P`)**: Track clean-round milestones directly on the stage card, or open the Progress dashboard for KPIs, a 20-round accuracy trend, a Major/Minor scale-degree ear profile, and 8-level mastery navigation.
- **Warm Web Audio Engine**: Felt-piano synthesis, breathing tonic drone, loop mode, and tempo control (`0.75×`, `1.0×`, `1.2×`).

## Local Development
```bash
npm run dev   # starts local server on http://localhost:4173
npm test      # runs Node unit tests for theory, levels, melodies, generator, and progress
```
