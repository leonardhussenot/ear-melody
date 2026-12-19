/**
 * Music theory primitives for functional (scale-degree) ear training.
 */

export const SCALE_SEMITONES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
};

export const DEGREE_LABELS = {
  major: {
    1: '1',
    2: '2',
    3: '3',
    4: '4',
    5: '5',
    6: '6',
    7: '7',
  },
  minor: {
    1: '1',
    2: '2',
    3: '♭3',
    4: '4',
    5: '5',
    6: '♭6',
    7: '♭7',
  },
};

export const DEGREE_COLORS = {
  major: {
    1: { name: 'Home', hint: 'Stable rest — tonal gravity center' },
    2: { name: 'Step', hint: 'Gentle pull down to 1' },
    3: { name: 'Warm', hint: 'Bright, settled major color' },
    4: { name: 'Suspend', hint: 'Half-step pull down to 3' },
    5: { name: 'Open', hint: 'Suspended & open — asks a question above 1' },
    6: { name: 'Wistful', hint: 'Soft lift — floats above 5' },
    7: { name: 'Leading', hint: 'Magnetic half-step pull up to 1' },
  },
  minor: {
    1: { name: 'Home', hint: 'Stable rest — tonal gravity center' },
    2: { name: 'Step', hint: 'Gentle tension pulling down to 1' },
    3: { name: 'Dark', hint: 'Expressive minor color (♭3)' },
    4: { name: 'Hollow', hint: 'Pulls gently down to ♭3' },
    5: { name: 'Open', hint: 'Suspended & open — asks a question above 1' },
    6: { name: 'Tender', hint: 'Half-step pull down to 5 (♭6)' },
    7: { name: 'Modal', hint: 'Whole-step lift toward 1 (♭7)' },
  },
};

const NOTE_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

/**
 * Convert a MIDI note number to frequency in Hz (A4 = 440Hz).
 */
export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Human-readable key name from a tonic MIDI number and mode.
 */
export function getKeyName(tonicMidi, mode = 'major') {
  const pc = ((tonicMidi % 12) + 12) % 12;
  return `${NOTE_NAMES[pc]} ${mode}`;
}

/**
 * Convert a scale degree (1..7) and octave offset (-1, 0, +1) into a MIDI note.
 */
export function degreeToMidi(tonicMidi, degree, octave = 0, mode = 'major') {
  const offsets = SCALE_SEMITONES[mode] || SCALE_SEMITONES.major;
  const semitone = offsets[degree - 1];
  if (semitone === undefined) {
    throw new Error(`Invalid scale degree: ${degree}`);
  }
  return tonicMidi + semitone + octave * 12;
}

/**
 * Compute relative pitch height (in semitones from tonic) for contour & visualization.
 */
export function noteRelativeSemitone(note, mode = 'major') {
  const offsets = SCALE_SEMITONES[mode] || SCALE_SEMITONES.major;
  return offsets[note.degree - 1] + (note.octave || 0) * 12;
}

/**
 * Compute melodic contour steps between consecutive notes: 'up' | 'same' | 'down'.
 * Returns an array of length (notes.length - 1).
 */
export function computeContour(notes, mode = 'major') {
  const steps = [];
  for (let i = 1; i < notes.length; i++) {
    const prev = noteRelativeSemitone(notes[i - 1], mode);
    const curr = noteRelativeSemitone(notes[i], mode);
    if (curr > prev) steps.push('up');
    else if (curr < prev) steps.push('down');
    else steps.push('same');
  }
  return steps;
}

/**
 * Choose a comfortable random tonic MIDI so the melody stays in a pleasant
 * listening/singing register (~G3 to G5, MIDI 55..79), or a true 4-string
 * electric/upright bass register (~F♯1 to G3, MIDI 30..55) for AirPods.
 */
export function pickComfortableTonic(notes, mode = 'major', avoidTonicMidi = null, register = 'melody') {
  const rels = notes.map((n) => noteRelativeSemitone(n, mode));
  const minRel = Math.min(...rels);
  const maxRel = Math.max(...rels);

  const isBass = register === 'bass';
  // Melody: MIDI 55 (G3) to 79 (G5), tonic 55..67 (fallback C4 = 60)
  // Bass: MIDI 30 (F♯1) to 55 (G3), tonic 33..45 (A1..A2, fallback D2 = 38)
  const lowBound = isBass
    ? Math.max(33, 30 - minRel)
    : Math.max(55, 55 - minRel);
  const highBound = isBass
    ? Math.min(45, 55 - maxRel)
    : Math.min(67, 79 - maxRel);

  const candidates = [];
  for (let m = lowBound; m <= highBound; m++) {
    candidates.push(m);
  }
  if (candidates.length === 0) {
    return isBass ? 38 : 60;
  }

  const filtered = avoidTonicMidi !== null && candidates.length > 1
    ? candidates.filter(
      (m) => m !== avoidTonicMidi
        && Math.abs(m - avoidTonicMidi) !== 12
        && (((m - avoidTonicMidi) % 12) + 12) % 12 !== 0
    )
    : candidates;

  const pool = filtered.length > 0 ? filtered : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Shift a tonic MIDI by whole octaves so its pitch class stays locked while
 * fitting comfortably inside the active register ('melody' or 'bass').
 */
export function fitTonicToRegister(tonicMidi, register = 'melody') {
  const [minTonic, maxTonic] = register === 'bass' ? [33, 45] : [55, 67];
  let m = tonicMidi;
  while (m < minTonic) m += 12;
  while (m > maxTonic) m -= 12;
  return m;
}

/**
 * Pedagogical resolution path back to the tonic (1) for a missed scale degree.
 * Returns an array of { degree, octave } steps starting at the given note.
 */
export function getResolutionPath(degree, octave = 0, mode = 'major') {
  if (degree === 1) {
    return [{ degree: 1, octave }];
  }
  if (mode === 'minor') {
    switch (degree) {
      case 2: return [{ degree: 2, octave }, { degree: 1, octave }];
      case 3: return [{ degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
      case 4: return [{ degree: 4, octave }, { degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
      case 5:
        return octave < 0
          ? [{ degree: 5, octave }, { degree: 6, octave }, { degree: 7, octave }, { degree: 1, octave: octave + 1 }]
          : [{ degree: 5, octave }, { degree: 4, octave }, { degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
      case 6: return [{ degree: 6, octave }, { degree: 5, octave }, { degree: 1, octave }];
      case 7: return [{ degree: 7, octave }, { degree: 1, octave: octave + 1 }];
      default: return [{ degree, octave }, { degree: 1, octave }];
    }
  }
  // Major mode (Benbassat functional resolution paths, stepwise 5 staircase)
  switch (degree) {
    case 2: return [{ degree: 2, octave }, { degree: 1, octave }];
    case 3: return [{ degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
    case 4: return [{ degree: 4, octave }, { degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
    case 5:
      return octave < 0
        ? [{ degree: 5, octave }, { degree: 6, octave }, { degree: 7, octave }, { degree: 1, octave: octave + 1 }]
        : [{ degree: 5, octave }, { degree: 4, octave }, { degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
    case 6: return [{ degree: 6, octave }, { degree: 7, octave }, { degree: 1, octave: octave + 1 }];
    case 7: return [{ degree: 7, octave }, { degree: 1, octave: octave + 1 }];
    default: return [{ degree, octave }, { degree: 1, octave }];
  }
}

/**
 * Format a degree label with subtle octave indicator when displayed in reveal/feedback.
 */
export function formatDegree(degree, mode = 'major', octave = 0, showOctave = false) {
  const base = (DEGREE_LABELS[mode] || DEGREE_LABELS.major)[degree] || String(degree);
  if (!showOctave || octave === 0) return base;
  return octave < 0 ? `${base}↓` : `${base}↑`;
}

/**
 * Choose the octave (-1, 0, +1) that places a guessed scale degree closest in pitch
 * to a reference note, enabling natural-sounding "Hear Yours" answer playback
 * when degree entry is octave-agnostic (1..7).
 */
export function resolveClosestOctave(degree, referenceNote, mode = 'major') {
  const offsets = SCALE_SEMITONES[mode] || SCALE_SEMITONES.major;
  if (offsets[degree - 1] === undefined) return 0;

  const refOctave = referenceNote?.octave ?? 0;
  const refSemi = noteRelativeSemitone(
    { degree: referenceNote?.degree ?? 1, octave: refOctave },
    mode
  );

  const candidates = [...new Set([refOctave, 0, -1, 1])].filter(
    (oct) => oct >= -1 && oct <= 1
  );

  let bestOctave = candidates[0];
  let bestDist = Infinity;
  for (const oct of candidates) {
    const semi = noteRelativeSemitone({ degree, octave: oct }, mode);
    const dist = Math.abs(semi - refSemi);
    if (dist < bestDist) {
      bestDist = dist;
      bestOctave = oct;
    }
  }
  return bestOctave;
}

/**
 * Convert user-entered scale degrees (1..7, octave-agnostic) into a playable
 * note array aligned with the actual melody's rhythm and closest register,
 * ready for side-by-side "Hear Yours" vs. "Hear Actual" audio comparison.
 */
export function buildUserAttemptNotes(actualNotes, enteredDegrees, mode = 'major') {
  return actualNotes.map((actual, idx) => {
    const actualOctave = actual.octave ?? 0;
    const beats = actual.beats ?? 1;
    const guessed = enteredDegrees?.[idx];

    if (guessed === actual.degree) {
      return {
        degree: actual.degree,
        octave: actualOctave,
        beats,
        isCorrect: true,
        actualDegree: actual.degree,
        actualOctave,
      };
    }

    if (Number.isInteger(guessed) && guessed >= 1 && guessed <= 7) {
      return {
        degree: guessed,
        octave: resolveClosestOctave(guessed, actual, mode),
        beats,
        isCorrect: false,
        actualDegree: actual.degree,
        actualOctave,
      };
    }

    return {
      degree: actual.degree,
      octave: actualOctave,
      beats,
      isCorrect: false,
      missing: true,
      actualDegree: actual.degree,
      actualOctave,
    };
  });
}

/**
 * Grade a transcription attempt using octave-agnostic functional scale-degree
 * matching (e.g., entering `5` matches both `5` and `5↓`; entering `7` matches `7↓`).
 */
export function gradeDegreeAttempt(actualNotes, enteredDegrees) {
  const totalCount = actualNotes.length;
  let correctCount = 0;
  const missedIndices = [];
  const missedDegrees = [];
  const testedDegrees = [];
  const perSlot = [];

  actualNotes.forEach((actual, index) => {
    const enteredDegree = enteredDegrees?.[index] ?? null;
    const isCorrect = enteredDegree === actual.degree;
    testedDegrees.push(actual.degree);

    if (isCorrect) {
      correctCount += 1;
    } else {
      missedIndices.push(index);
      missedDegrees.push(actual.degree);
    }

    perSlot.push({
      index,
      expectedDegree: actual.degree,
      expectedOctave: actual.octave ?? 0,
      enteredDegree,
      isCorrect,
    });
  });

  const accuracy = totalCount > 0 ? correctCount / totalCount : 1;
  return {
    correctCount,
    totalCount,
    accuracy,
    missedIndices,
    missedDegrees,
    testedDegrees,
    perSlot,
  };
}

/**
 * Convert an array of normalized heights (0 = low, 1 = high) into consecutive
 * contour directions ('up' | 'same' | 'down'), treating differences smaller than
 * `snapEpsilon` as 'same'.
 */
export function deriveContourFromHeights(heights, snapEpsilon = 0.015) {
  const steps = [];
  for (let i = 1; i < heights.length; i++) {
    const diff = heights[i] - heights[i - 1];
    if (Math.abs(diff) < snapEpsilon) steps.push('same');
    else if (diff > 0) steps.push('up');
    else steps.push('down');
  }
  return steps;
}
