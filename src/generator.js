import { getLevelById } from './levels.js';
import { getFamiliarMelodiesForLevel } from './melodies.js';
import { getDegreeWeights, getLevelMastery } from './progress.js';
import { noteRelativeSemitone } from './theory.js';

/**
 * Musically structured melody generator.
 * Instead of robotic equal-duration random notes, phrases use real rhythmic cells,
 * stepwise-weighted voice leading, clear tonic gravity, and authentic cadence endings.
 */

const RHYTHM_PATTERNS = {
  4: [
    [1, 1, 1, 2],
    [1.5, 0.5, 1, 2],
    [0.5, 1, 1, 2],
    [1, 0.5, 0.5, 2],
  ],
  5: [
    [1, 1, 1, 1, 2],
    [1, 0.5, 0.5, 1, 2],
    [0.5, 1, 1, 1, 2],
    [1.5, 0.5, 1, 1, 2],
  ],
  6: [
    [1, 1, 1, 1, 1, 2],
    [1, 0.5, 0.5, 1, 1, 2],
    [0.5, 0.5, 1, 1, 1, 2],
    [1.5, 0.5, 1, 0.5, 0.5, 2],
  ],
  7: [
    [1, 1, 0.5, 0.5, 1, 1, 2],
    [0.5, 1, 1, 1, 0.5, 1, 2],
    [1, 1, 1, 1, 1, 1, 2],
    [1.5, 0.5, 1, 1, 1, 1, 2],
  ],
  8: [
    [1, 1, 1, 1, 1, 1, 1, 2],
    [0.5, 0.5, 1, 1, 1, 0.5, 0.5, 2],
    [1, 0.5, 0.5, 1, 1, 1, 1, 2],
  ],
  9: [
    [0.5, 1, 1, 0.5, 1, 1, 1, 1, 2],
    [1, 0.5, 0.5, 1, 1, 0.5, 0.5, 1, 2],
  ],
};

function randChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function weightedPick(items, weightFn) {
  const weights = items.map(weightFn);
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return randChoice(items);
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/**
 * Build candidate pitch pool (degree + octave) for a level and register.
 */
function buildPitchPool(level, register = 'melody') {
  const pool = [];
  const hasEntry = (deg, oct) => pool.some((p) => p.degree === deg && p.octave === oct);
  const add = (deg, oct) => {
    if (!hasEntry(deg, oct)) pool.push({ degree: deg, octave: oct });
  };

  for (const degree of level.allowedDegrees) {
    add(degree, 0);
  }
  // Allow lower 5↓ / 7↓ / upper 1↑ in higher levels for musical realism
  if (level.allowedDegrees.length >= 7) {
    if (level.allowedDegrees.includes(5)) add(5, -1);
    if (level.allowedDegrees.includes(7)) add(7, -1);
    if (level.allowedDegrees.includes(1)) add(1, 1);
  } else if (level.slug === 'home-vs-open' || level.slug === 'home-vs-open-flash') {
    // Keep 1·5 training strictly inside unambiguous 5↓ · 1 · 5 space (no 5↔1↑ tonal-flip traps)
    add(5, -1);
  } else if (level.slug === 'core-pillars') {
    // Allow low 5↓ in triad fanfares occasionally
    add(5, -1);
  }

  // Idiomatic bass vocabulary: low 5↓ in any level allowing 5, plus low 6↓ in 7-note scales
  if (register === 'bass') {
    if (level.allowedDegrees.includes(5)) add(5, -1);
    if (level.allowedDegrees.length >= 7 && level.allowedDegrees.includes(6)) {
      add(6, -1);
    }
  }
  return pool;
}

/**
 * Generate a fresh, musically idiomatic phrase tailored to a level.
 * Optionally accepts `{ progress, degreeWeights, register }` to softly bias
 * practice toward scale degrees the learner misses most, while preserving
 * natural voice-leading and cadences.
 */
export function generateFreshMelody(levelId, options = {}) {
  const level = getLevelById(levelId);
  const mode = level.mode;
  const register = options?.register === 'bass' || options?.register === 'melody'
    ? options.register
    : (Math.random() < 0.30 ? 'bass' : 'melody');
  const isBass = register === 'bass';

  // Single-note flash drills (L3: 1 vs 5, L7: 5·6·7·1) — plays 1 note above/below
  // home so the learner hears functional color over the pure drone, not pitch height
  if (level.taskType === 'flash-single') {
    const isUpperDrill = level.slug === 'upper-scale-flash';
    const candidates = isUpperDrill
      ? [
        { degree: 6, octave: 0, weight: 1.8 },
        { degree: 6, octave: -1, weight: 1.3 },
        { degree: 7, octave: 0, weight: 1.5 },
        { degree: 7, octave: -1, weight: 1.5 },
        { degree: 5, octave: 0, weight: 1.1 },
        { degree: 5, octave: -1, weight: 0.8 },
        { degree: 1, octave: 0, weight: 1.4 },
      ]
      : [
        { degree: 1, octave: 0, weight: 2.0 },
        { degree: 5, octave: 0, weight: 1.0 },
        { degree: 5, octave: -1, weight: 1.0 },
      ];
    const lastKey = options?.lastFlashKey || null;
    const filtered = lastKey
      ? candidates.filter((c) => `${c.degree}:${c.octave}` !== lastKey)
      : candidates;
    const pick = weightedPick(filtered.length > 0 ? filtered : candidates, (c) => c.weight);
    const note = { degree: pick.degree, octave: pick.octave, beats: 2 };

    let insight;
    if (pick.degree === 1) {
      insight = 'Home (1) — melts seamlessly into the tonic drone with zero extra color.';
    } else if (pick.degree === 5) {
      insight = pick.octave < 0
        ? 'Low Open (5↓) — sits below home and pulls upward a fourth (5↓ → 6↓ → 7↓ → 1).'
        : 'Open (5) — forms a hollow power fifth above the drone and walks down 5 → 4 → 3 → 2 → 1.';
    } else if (pick.degree === 6) {
      insight = pick.octave < 0
        ? 'Low Wistful (6↓) — the bittersweet relative minor drop below home (6↓ → 7↓ → 1, like Stand By Me).'
        : 'Wistful (6) — floats softly a whole step above 5 (sighing 6 → 5, or climbing 6 → 7 → 1).';
    } else {
      insight = pick.octave < 0
        ? 'Low Leading (7↓) — sits a tight half step directly underneath Home (7↓ → 1).'
        : 'Leading (7) — pulls urgently a half step upward into high Home (7 → 1↑).';
    }

    return {
      id: `flash-${levelId}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      title: isBass ? 'Single Note · Bass' : 'Single Note',
      composer: isBass ? 'Bass Flash Drill' : 'Ear Flash Drill',
      isFamiliar: false,
      register: isBass ? 'bass' : 'melody',
      mode,
      bpm: 84,
      insight,
      notes: [note],
    };
  }

  const [minLen, maxLen] = level.lengthRange;
  const length = randInt(minLen, maxLen);
  const pool = buildPitchPool(level, register);
  const degreeWeights = options?.degreeWeights
    || (options?.progress ? getDegreeWeights(options.progress, mode, level.allowedDegrees) : null);

  const rhythmChoices = RHYTHM_PATTERNS[length] || [Array(length - 1).fill(1).concat([2])];
  const beats = randChoice(rhythmChoices);

  // Determine strong starting notes (for 1·5 phrases, anchor firmly on main 1 or low 5↓ pickup)
  const startPool = pool.filter((p) => {
    if (level.slug === 'home-vs-open') {
      return (p.degree === 1 && p.octave === 0) || (p.degree === 5 && p.octave === -1);
    }
    if (level.taskType === 'find-root') return [1, 3, 5].includes(p.degree) && p.octave === 0;
    if (level.taskType === 'root-then-transcribe') return [1, 3, 5].includes(p.degree);
    return [1, 3, 5].includes(p.degree) && p.octave >= -1 && p.octave <= 0;
  });

  const notes = [];
  const effectiveStartPool = startPool.length > 0 ? startPool : pool;
  let current = weightedPick(effectiveStartPool, (p) => {
    const baseWeight = level.slug === 'home-vs-open'
      ? (p.degree === 1 ? 3.5 : 1.0)
      : 1.0;
    return baseWeight * (degreeWeights ? (degreeWeights[p.degree] ?? 1) : 1);
  });
  notes.push({ degree: current.degree, octave: current.octave, beats: beats[0] });

  // Strong cadence requirement for Find-Root, Root-First, and 1·5 bridge phrases
  const mustEndOnOne = level.slug === 'home-vs-open'
    ? Math.random() < 0.78
    : (level.taskType === 'find-root' || level.taskType === 'root-then-transcribe')
      ? Math.random() < 0.72
      : Math.random() < 0.65;

  for (let i = 1; i < length; i++) {
    const isLast = i === length - 1;
    const isPenultimate = i === length - 2;
    const prevSemi = noteRelativeSemitone(current, mode);

    let candidates = pool;

    if (isLast && mustEndOnOne) {
      // Resolve to tonic (1) closest to the previous note
      const tonics = pool.filter((p) => p.degree === 1);
      candidates = [tonics.reduce((best, p) => {
        const d1 = Math.abs(noteRelativeSemitone(p, mode) - prevSemi);
        const d2 = Math.abs(noteRelativeSemitone(best, mode) - prevSemi);
        return d1 < d2 ? p : best;
      })];
    } else if (isLast) {
      // Cadential resting note (1, 3, or 5)
      const cadential = pool.filter((p) => [1, 3, 5].includes(p.degree) && p.octave === 0);
      if (cadential.length > 0) candidates = cadential;
    } else if (isPenultimate && mustEndOnOne && level.allowedDegrees.length >= 4) {
      // Approach 1 musically via 2, 7, 3, or 5
      const approaches = pool.filter((p) => [2, 7, 3, 5].includes(p.degree));
      if (approaches.length > 0) candidates = approaches;
    }

    const next = weightedPick(candidates, (cand) => {
      const candSemi = noteRelativeSemitone(cand, mode);
      const dist = Math.abs(candSemi - prevSemi);

      let voiceWeight;
      if (level.slug === 'home-vs-open') {
        // Treat 1↔5 (7st) and 1↔5↓ (5st) equally; keep 5↔5↓ octave jumps rare
        if (dist === 0) voiceWeight = i <= 2 ? 0.9 : 0.45;
        else if (dist === 5 || dist === 7) voiceWeight = 2.8;
        else voiceWeight = 0.15;
      } else if (dist === 0) {
        // Avoid too many consecutive identical notes (except occasional groove root double-hits in bass)
        voiceWeight = level.taskType === 'contour'
          ? 1.1
          : isBass && i <= 2
            ? 1.15
            : i === 1
              ? 0.55
              : 0.28;
      } else if (dist <= 3) {
        // Stepwise motion (1–3 semitones) is the backbone of natural melodies
        voiceWeight = isBass ? 3.2 : 4.2;
      } else if (isBass && (dist === 5 || dist === 7)) {
        // Idiomatic fourth / fifth bass leaps
        voiceWeight = 2.2;
      } else if (dist <= 5) {
        // Triad leaps (4–5 semitones)
        voiceWeight = 2.5;
      } else if (dist <= 9) {
        // Fifth / sixth leaps (6–9 semitones)
        voiceWeight = level.allowedDegrees.length >= 7 ? 1.1 : 0.7;
      } else {
        // Wide octave leaps rare
        voiceWeight = !level.defaultDrone && dist === 12 ? 0.45 : isBass && dist === 12 ? 0.35 : 0.12;
      }

      if (!degreeWeights) return voiceWeight;

      // Softly favor weak degrees without breaking cadences or introducing wide leaps
      const rawAdaptive = degreeWeights[cand.degree] ?? 1;
      const adaptiveFactor = isLast
        ? 1 + (rawAdaptive - 1) * 0.25
        : dist <= 5
          ? rawAdaptive
          : 1 + (rawAdaptive - 1) * 0.4;

      return voiceWeight * adaptiveFactor;
    });

    notes.push({ degree: next.degree, octave: next.octave, beats: beats[i] });
    current = next;
  }

  // Guarantee 1·5 phrase level always includes main 1 (octave 0) and at least one 5
  if (level.slug === 'home-vs-open') {
    if (!notes.some((nt) => nt.degree === 1 && nt.octave === 0)) {
      notes[notes.length - 1] = { degree: 1, octave: 0, beats: beats[beats.length - 1] };
    }
    if (!notes.some((nt) => nt.degree === 5)) {
      const targetIdx = notes.length > 2 ? 1 : 0;
      notes[targetIdx] = { degree: 5, octave: 0, beats: beats[targetIdx] };
    }
  }

  // Guarantee Level 1 & Root+Ear always contain at least one tonic (1)
  if ((level.taskType === 'find-root' || level.taskType === 'root-then-transcribe') && !notes.some((nt) => nt.degree === 1)) {
    notes[notes.length - 1] = { degree: 1, octave: 0, beats: beats[beats.length - 1] };
  }

  // Guarantee Level 1 isn't trivially all 1s
  if (level.taskType === 'find-root' && notes.every((nt) => nt.degree === 1)) {
    notes[1] = { degree: 3, octave: 0, beats: beats[1] };
    if (notes.length > 3) notes[2] = { degree: 5, octave: 0, beats: beats[2] };
  }

  // Guarantee Level 2 contour has at least two distinct directions
  if (level.taskType === 'contour') {
    const semis = notes.map((nt) => noteRelativeSemitone(nt, mode));
    const allEqual = semis.every((s) => s === semis[0]);
    if (allEqual) {
      notes[1] = { degree: 3, octave: 0, beats: beats[1] };
      notes[notes.length - 1] = { degree: 1, octave: 0, beats: beats[notes.length - 1] };
    }
  }

  const descriptor = isBass
    ? (mode === 'minor' ? 'Fresh Minor Bass Groove' : 'Fresh Bass Groove')
    : (mode === 'minor' ? 'Fresh Minor Phrase' : 'Fresh Musical Phrase');

  return {
    id: `fresh-${levelId}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    title: descriptor,
    composer: isBass ? 'Generated Bass Line' : 'Generated Motif',
    isFamiliar: false,
    register: isBass ? 'bass' : 'melody',
    mode,
    bpm: mode === 'minor' ? 98 : level.id <= 2 ? 96 : 104,
    insight: buildFreshInsight(notes, mode),
    notes,
  };
}

function buildFreshInsight(notes, mode) {
  const first = notes[0].degree;
  const last = notes[notes.length - 1].degree;
  const homeCount = notes.filter((x) => x.degree === 1).length;
  const format = (d) => {
    if (mode === 'minor' && [3, 6, 7].includes(d)) return `♭${d}`;
    return String(d);
  };

  if (last === 1) {
    return `Starts on ${format(first)} and resolves home to 1 (${homeCount} tonic landing${homeCount === 1 ? '' : 's'}).`;
  }
  return `Starts on ${format(first)} and pauses open on ${format(last)} — hear how it still wants to return to 1.`;
}

/**
 * Pick the next melody for a level respecting source ('familiar' | 'fresh' | 'mixed'),
 * avoiding repeating recently played melody IDs, and optionally applying adaptive
 * weak-degree weighting via `{ progress, degreeWeights }`.
 */
export function pickMelodyForLevel(levelId, source = 'mixed', recentIds = [], options = {}) {
  const level = getLevelById(levelId);
  if (level.taskType === 'flash-single') {
    return generateFreshMelody(levelId, options);
  }
  const degreeWeights = options?.degreeWeights
    || (options?.progress ? getDegreeWeights(options.progress, level.mode, level.allowedDegrees) : null);

  const familiarPool = getFamiliarMelodiesForLevel(levelId).map((m) => ({
    ...m,
    isFamiliar: true,
  }));

  const chooseFamiliar = () => {
    if (familiarPool.length === 0) return generateFreshMelody(levelId, { ...options, degreeWeights });
    const freshChoices = familiarPool.filter((m) => !recentIds.includes(m.id));
    const pool = freshChoices.length > 0 ? freshChoices : familiarPool;

    if (!degreeWeights) return randChoice(pool);

    return weightedPick(pool, (melody) => {
      const uniqueDegrees = new Set(melody.notes.map((nt) => nt.degree));
      let extraBoost = 0;
      for (const deg of uniqueDegrees) {
        extraBoost += Math.max(0, (degreeWeights[deg] ?? 1) - 1);
      }
      return 1 + extraBoost * 0.35;
    });
  };

  if (source === 'familiar') {
    return chooseFamiliar();
  }
  if (source === 'fresh') {
    return generateFreshMelody(levelId, { ...options, degreeWeights });
  }

  // 'mixed': mastery-adaptive interleaving (60% familiar early -> 45% familiar once mastery >= 60%)
  const mastery = options?.progress ? getLevelMastery(options.progress, levelId) : 0;
  const familiarChance = mastery >= 60 ? 0.45 : 0.6;
  if (familiarPool.length > 0 && Math.random() < familiarChance) {
    return chooseFamiliar();
  }
  return generateFreshMelody(levelId, { ...options, degreeWeights });
}
