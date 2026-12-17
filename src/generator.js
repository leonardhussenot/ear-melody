import { getLevelById } from './levels.js';
import { getFamiliarMelodiesForLevel } from './melodies.js';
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
 * Build candidate pitch pool (degree + octave) for a level.
 */
function buildPitchPool(level) {
  const pool = [];
  for (const degree of level.allowedDegrees) {
    pool.push({ degree, octave: 0 });
  }
  // Allow lower 5↓ / 7↓ / 6↓ or upper 1↑ in higher levels for musical realism
  if (level.id >= 5) {
    if (level.allowedDegrees.includes(5)) pool.push({ degree: 5, octave: -1 });
    if (level.allowedDegrees.includes(7)) pool.push({ degree: 7, octave: -1 });
    if (level.allowedDegrees.includes(1)) pool.push({ degree: 1, octave: 1 });
  }
  if (level.id === 3) {
    // Allow low 5↓ in triad fanfares occasionally
    pool.push({ degree: 5, octave: -1 });
  }
  return pool;
}

/**
 * Generate a fresh, musically idiomatic phrase tailored to a level.
 */
export function generateFreshMelody(levelId) {
  const level = getLevelById(levelId);
  const [minLen, maxLen] = level.lengthRange;
  const length = randInt(minLen, maxLen);
  const pool = buildPitchPool(level);
  const mode = level.mode;

  const rhythmChoices = RHYTHM_PATTERNS[length] || [Array(length - 1).fill(1).concat([2])];
  const beats = randChoice(rhythmChoices);

  // Determine strong starting notes (mostly 1, 3, or 5, or low 5 pickup)
  const startPool = pool.filter((p) => {
    if (level.id === 1) return [1, 3, 5].includes(p.degree) && p.octave === 0;
    if (level.id === 6) return [1, 3, 5].includes(p.degree);
    return [1, 3, 5].includes(p.degree) && p.octave >= -1 && p.octave <= 0;
  });

  const notes = [];
  let current = randChoice(startPool.length > 0 ? startPool : pool);
  notes.push({ degree: current.degree, octave: current.octave, beats: beats[0] });

  // Strong cadence requirement for Find-Root and Root-First levels
  const mustEndOnOne = level.taskType === 'find-root' || level.taskType === 'root-then-transcribe'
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

      // Avoid too many consecutive identical notes (except occasional expressive repeat)
      if (dist === 0) {
        if (level.taskType === 'contour') return 1.1; // let 'same' appear meaningfully in contour level
        return i === 1 ? 0.55 : 0.28;
      }
      // Stepwise motion (1–3 semitones) is the backbone of natural melodies
      if (dist <= 3) return 4.2;
      // Triad leaps (4–5 semitones)
      if (dist <= 5) return 2.5;
      // Fifth / sixth leaps (6–9 semitones)
      if (dist <= 9) return level.id >= 5 ? 1.1 : 0.7;
      // Wide octave leaps rare
      return level.id >= 6 && dist === 12 ? 0.45 : 0.12;
    });

    notes.push({ degree: next.degree, octave: next.octave, beats: beats[i] });
    current = next;
  }

  // Guarantee Level 1 & Level 6 always contain at least one tonic (1)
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

  const descriptor = mode === 'minor' ? 'Fresh Minor Phrase' : 'Fresh Musical Phrase';

  return {
    id: `fresh-${levelId}-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    title: descriptor,
    composer: 'Generated Motif',
    isFamiliar: false,
    mode,
    bpm: level.id <= 2 ? 96 : level.id === 7 ? 98 : 104,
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
 * Pick the next melody for a level respecting source ('familiar' | 'fresh' | 'mixed')
 * and avoiding repeating the immediately previous melody ID.
 */
export function pickMelodyForLevel(levelId, source = 'mixed', recentIds = []) {
  const familiarPool = getFamiliarMelodiesForLevel(levelId).map((m) => ({
    ...m,
    isFamiliar: true,
  }));

  const chooseFamiliar = () => {
    if (familiarPool.length === 0) return generateFreshMelody(levelId);
    const freshChoices = familiarPool.filter((m) => !recentIds.includes(m.id));
    const pool = freshChoices.length > 0 ? freshChoices : familiarPool;
    return randChoice(pool);
  };

  if (source === 'familiar') {
    return chooseFamiliar();
  }
  if (source === 'fresh') {
    return generateFreshMelody(levelId);
  }

  // 'mixed': 60% familiar, 40% fresh musical phrases
  if (familiarPool.length > 0 && Math.random() < 0.6) {
    return chooseFamiliar();
  }
  return generateFreshMelody(levelId);
}
