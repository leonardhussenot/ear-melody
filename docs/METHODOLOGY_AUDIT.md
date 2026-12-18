# Ear Melody — Music-Cognition & Aural-Skills Pedagogy Audit

## Executive Summary

This document audits the curriculum, grading, and melody-generation engine of **Ear Melody** against empirical music-cognition research and modern functional aural-skills pedagogy, and records the upgrades implemented across `src/levels.js`, `src/theory.js`, `src/progress.js`, and `src/generator.js`.

---

## (a) What the Existing Architecture Got Right

1. **Functional Scale-Degree Orientation over Isolated Intervals (Benbassat, Konyi, Huron, Kodály)**
   - Instead of drilling decontextualized intervals, the app anchors every note to a tonal center (`1` / movable *do*) and pairs degrees with affective descriptors (`DEGREE_COLORS`: e.g., `4` *Suspend*, `7` *Leading*, `♭6` *Tender*).
   - This aligns directly with **David Huron's** *Sweet Anticipation* (2006): scale-degree *qualia* emerge from statistical expectations relative to a tonic rather than raw semitone distance.
   - It mirrors **Max Konyi's** *Sonofield* continuous-drone methodology (Levels 1–5 supply a sustained tonic drone so learners perceive gravitational tension directly) and **Kodály movable-do** functional labeling.

2. **Benbassat Resolution Paths on Missed Notes**
   - `getResolutionPath` in `src/theory.js` implements **Alain Benbassat's** (*Functional Ear Trainer*) resolution trajectories (e.g., `4 → 3 → 2 → 1`, `6 → 7 → 1↑`, `♭6 → 5 → 1`), transforming errors into immediate auditory schema reinforcement rather than inert red/green feedback.

3. **Karpinski's Extractive Listening, Protonotation, & Tonic Inference**
   - **Level 1 (`find-home`)** isolates a single listening parameter—detecting tonic landings (`1`)—directly applying **Gary Karpinski's** *extractive listening* (2000) to prevent working-memory overload.
   - **Level 2 (`contour`)** builds pre-symbolic directional mapping (`↑ / → / ↓`), functioning as digital *protonotation* before degree labeling.
   - **Level 6 (`root-then-transcribe`)** removes the drone and explicitly tests **tonic inference** (Karpinski, 2000, 2021) as Phase 1 before full transcription in Phase 2.

4. **Do-Based Minor Representation**
   - `SCALE_SEMITONES.minor` (`[0, 2, 3, 5, 7, 8, 10]`) and `DEGREE_LABELS.minor` (`1, 2, ♭3, 4, 5, ♭6, ♭7`) follow **Karpinski's** (2021) cognitive argument for *do-based minor*: locking `1` to the minor tonic preserves parallel scale-degree hierarchy (`1` and `5` remain invariant structural pillars) rather than forcing learners to re-map tonic to `6` (*la-based minor*).

5. **Audiation via Familiar Repertoire + Key Rotation**
   - Mixing recognizable melodies with idiomatic fresh phrases (`pickMelodyForLevel`) and shifting keys each round (`pickComfortableTonic`) operationalizes **Edwin Gordon's** *Music Learning Theory* (MLT): learners build a tonal-pattern vocabulary through audiation rather than memorizing fixed pitch heights.

---

## (b) Pedagogical Gaps Identified from Research

### 1. Stepwise (1–2–3) vs. Triadic (1–3–5) Scaffolding Before Full Pentachord (1–5)
- **Research Tension:**
  - **Edwin Gordon (MLT)** and **Krumhansl & Kessler's** tonal-hierarchy probe-tone studies place the tonic triad (`1, 3, 5`) as the primary cognitive frame of tonality; learners classify stable triad pillars more reliably over a drone than unstable passing tones.
  - Conversely, **Kodály** (`so–mi` followed by `do–re–mi`) and **David Reed's** *Improvise for Real* (IFR) emphasize that **stepwise** motion (`1–2–3` / `3–2–1`) is more natural to sing and track vocally than wide triadic skips (`1–5`).
- **Evaluation of Levels 1–4:**
  - Keeping **Level 3 (`1, 3, 5`)** before **Level 4 (`1–5`)** is sound *provided* Levels 1 and 2 already immerse the learner in predominantly stepwise repertoire (`3–2–1`, `1–2–3`) before transcription begins, and `generator.js` prioritizes stepwise voice-leading (`dist <= 3` weight `4.2` vs. triad leap `2.5`) once `2` and `4` unlock in Level 4.
  - Updated Level 2 & Level 4 copy makes this bridge explicit (stepwise & triadic contour in Level 2 → structural pillars `1, 3, 5` in Level 3 → stepwise directional pulls `4 → 3` and `2 → 1` in Level 4).

### 2. Minor Mode Cognitive Overload (Former Level 7)
- **Gap:** Previously, Level 7 jumped simultaneously across **three** difficulty axes at once:
  1. Introducing all three minor inflections (`♭3`, `♭6`, `♭7`) simultaneously,
  2. Extending phrase length to `6–9` notes, and
  3. Turning the tonic drone **off** (`defaultDrone: false`).
- **Research Verdict:** In Karpinski's tonic-inference model and Konyi's drone method, learners exposed to unanchored natural minor (`1, 2, ♭3, 4, 5, ♭6, ♭7`) without a tonic drone frequently undergo *relative-major capture*—hearing `♭3` as `1` (*do*) and `1` as `6` (*la*). Furthermore, introducing `♭3`, `♭6`, and `♭7` simultaneously mirrors skipping Level 4 (`1–5`) and jumping straight to `1–7` in major.

### 3. Lack of Adaptive Spaced Practice on Weak Scale Degrees
- **Gap:** `src/progress.js` only stored aggregate per-level scores (`attempts`, `perfect`, `recentScores`), and `src/generator.js` sampled scale degrees uniformly modulo voice-leading weights. A learner who repeatedly confuses `6` vs. `4` or `♭6` vs. `♭7` received no targeted re-exposure.
- **Research Verdict:** Spacing and targeted retrieval practice on high-error items—while preserving natural tonal syntax rather than drilling isolated blips—accelerates discrimination of subtle qualia (Huron, 2006; Gordon MLT pattern reinforcement).

### 4. Side-by-Side Answer Playback & Octave-Agnostic Grading Clarity
- **Gap:** Grading in `src/app.js` compared `degreeEntries[i] === nt.degree` inline without a shared pure helper in `src/theory.js`, and there was no pure helper to reconstruct a musically registered "Hear Yours" note sequence when the user entered wrong degrees on an octave-agnostic `1–7` pad.
- **Research Verdict:** Immediate contrastive auditory comparison (*what I heard* vs. *what actually played*) sharpens Huron's *Prediction/Appraisal* loop in ITPRA theory, provided wrong guesses are voiced in the closest musical register rather than jumping awkwardly by an octave.

---

## (c) Exact Curriculum & Engine Upgrades Implemented

### 1. 8-Level Curriculum with Two-Stage Minor Scaffolding (`src/levels.js`)

| Level | Slug | Mode | Degrees | Drone | Length | Goal | Pedagogical Role |
|---|---|---|---|---|---|---|---|
| 1 | `find-home` | major | `1–5` | On (`0.24`) | `4–6` | 5 | Extractive listening for tonic `1` |
| 2 | `contour` | major | `1–6` | On (`0.22`) | `4–6` | 5 | Directional protonotation (`↑ / → / ↓`) |
| 3 | `core-pillars` | major | `1, 3, 5` | On (`0.22`) | `4–7` | 6 | Tonic-triad stability anchors |
| 4 | `pentachord` | major | `1–5` | On (`0.20`) | `5–8` | 6 | Stepwise neighbors `2` and `4` (`4→3`, `2→1`) |
| 5 | `major-full` | major | `1–7` | On (`0.14`) | `5–8` | 7 | Full major qualia (`6` wistful, `7` leading) |
| 6 | `root-then-transcribe` | major | `1–7` | Off | `5–9` | 7 | Two-phase unassisted tonic inference |
| **7** | **`minor-pentachord`** | **minor** | **`1, 2, ♭3, 4, 5`** | **On (`0.20`)** | **`5–7`** | **6** | **Isolate dark `♭3` & minor pentachord over drone** |
| **8** | **`minor-mode`** | **minor** | **`1, 2, ♭3, 4, 5, ♭6, ♭7`** | **Off** | **`6–9`** | **7** | **Full natural minor mastery (`♭6`, `♭7`) unassisted** |

- Backwards-compatibility preserved: exports remain `LEVELS` and `getLevelById`, and `taskType` remains strictly within `'find-root' | 'contour' | 'transcribe' | 'root-then-transcribe'`.
- **Melody Tagging Criteria for `src/melodies.js` (for Stage 2):**
  - **Level 7:** `mode: 'minor'` melodies using **only** degrees `{1, 2, 3, 4, 5}` (e.g., *Frère Jacques in Minor*, *Carol of the Bells*, *Scarborough Fair*, *God Rest Ye Merry Gentlemen*, *Korobeiniki*, *House of the Rising Sun*, *Wayfaring Stranger*). Shorter/core `{1..5}` melodies carry `[7]` or `[7, 8]`.
  - **Level 8:** Any `mode: 'minor'` melody containing degree `6` (`♭6`) or `7` (`♭7`) **must** be tagged `[8]` (without `7`), alongside longer `6–9` note `{1..5}` minor melodies tagged `[7, 8]`.

### 2. Answer Playback & Octave-Agnostic Grading Helpers (`src/theory.js`)
- `resolveClosestOctave(degree, referenceNote, mode = 'major')`: Selects the octave (`-1 | 0 | 1`) placing a guessed degree closest in pitch to the target note (so a guessed `6` near `7↓` plays `6↓`, not a major 7th above).
- `buildUserAttemptNotes(actualNotes, enteredDegrees, mode = 'major')`: Converts octave-agnostic user entries (`1..7`) into a playable note array preserving the melody's rhythm and natural register for `"Hear Yours"` vs. `"Hear Actual"` playback.
- `gradeDegreeAttempt(actualNotes, enteredDegrees)`: Centralizes octave-agnostic degree grading (`correctCount`, `totalCount`, `accuracy`, `missedIndices`, `missedDegrees`, `testedDegrees`, `perSlot`).

### 3. Per-Mode Adaptive Spaced Practice (`src/progress.js` & `src/generator.js`)
- `src/progress.js`:
  - Added per-mode `degreeStats` (`major` & `minor`, degrees `1..7`: `{ seen, missed, lastMissedAt }`) in `createEmptyProgress()` and safely merged in `loadProgress()` for seamless migration of existing v1 saves.
  - Extended `recordRoundResult(progress, levelId, accuracy, details = {})` backwards-compatibly to accept optional `{ missedDegrees, testedDegrees, mode }`.
  - Added `getDegreeWeights(progress, mode, allowedDegrees)` returning bounded weights `[1.0, 2.6]` combining Laplace-smoothed miss rate with exponential recency spacing decay (`exp(-roundsSince / 12)`), plus `getWeakestDegreesSummary(progress, mode, limit)`.
- `src/generator.js`:
  - Extended `generateFreshMelody(levelId, options = {})` and `pickMelodyForLevel(levelId, source, recentIds, options = {})` backwards-compatibly to accept `{ progress, degreeWeights }`.
  - Softly multiplies candidate note weights by `degreeWeights` while damping adaptation on cadences and wide leaps (`dist > 5`) so stepwise voice-leading and tonic cadences stay musical. Also softly boosts familiar melodies that contain weak degrees.

---

## References

- Benbassat, A. *Functional Ear Trainer* — Resolution-path pedagogy and tonal-context relative pitch training.
- Gordon, E. E. (2012). *Learning Sequences in Music: A Contemporary Music Learning Theory*. GIA Publications.
- Huron, D. (2006). *Sweet Anticipation: Music and the Psychology of Expectation*. MIT Press.
- Karpinski, G. S. (2000). *Aural Skills Acquisition: The Development of Listening, Reading, and Performing Skills in College-Level Musicians*. Oxford University Press.
- Karpinski, G. S. (2021). "Choosing a Solmization System." *Music Theory Online*, 27(2).
- Konyi, M. *Sonofield* — Drone-based scale-degree feeling-state ear training.
- Krumhansl, C. L., & Kessler, E. J. (1982). "Tracing the dynamic changes in perceived tonal organization in a spatial representation of musical keys." *Psychological Review*, 89(4), 334–368.
- Reed, D. *Improvise for Real* — Functional scale-degree ear training and stepwise/triadic improvisation.
