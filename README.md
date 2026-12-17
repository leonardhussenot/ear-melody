# Tonic — Minimalist Relative Ear Training

A minimalist, zero-dependency web app for training **functional relative pitch** and **melodic transcription** through real musical phrases.

## Features
- **7-level progressive ladder**:
  1. **Find Home (`1`)** — identify tonic landings over a drone
  2. **Melodic Contour** — map pitch direction (`↑`, `→`, `↓`) with live SVG contour drawing
  3. **Core Pillars (`1 · 3 · 5`)** — transcribe triad-driven melodies
  4. **Pentachord (`1–5`)** — add stepwise pulls (`2`, `4`)
  5. **Full Major (`1–7`)** — full major scale with resolution feedback on misses
  6. **Root First, Then Transcribe** — no drone; find `1` unassisted, then transcribe the remaining degrees
  7. **Natural Minor (`1, 2, ♭3, 4, 5, ♭6, ♭7`)** — longer minor melodies (6–9 notes)
- **Familiar & Fresh Melodies**: Toggle between 39 curated recognizable tunes (*Happy Birthday*, *Ode to Joy*, *Twinkle Twinkle*, *Au Clair de la Lune*, *Scarborough Fair*, *Tetris*, etc.) and musically generated phrases.
- **Blind / Title Shown (Audiate)**: Practice hearing familiar tunes in your head before pressing Play.
- **Warm Web Audio Engine**: Felt-piano synthesis, breathing tonic drone, loop mode, tempo control, randomized keys, and step-by-step **Resolve → `1`** feedback.

## Local Development
```bash
npm run dev   # starts local server on http://localhost:4173
npm test      # runs Node unit tests for theory, melodies, generator, and progress
```
