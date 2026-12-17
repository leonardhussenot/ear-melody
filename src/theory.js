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
    5: { name: 'Open', hint: 'Strong pillar — balances 1' },
    6: { name: 'Wistful', hint: 'Soft lift — floats above 5' },
    7: { name: 'Leading', hint: 'Magnetic half-step pull up to 1' },
  },
  minor: {
    1: { name: 'Home', hint: 'Stable rest — tonal gravity center' },
    2: { name: 'Step', hint: 'Gentle tension pulling down to 1' },
    3: { name: 'Dark', hint: 'Expressive minor color (♭3)' },
    4: { name: 'Hollow', hint: 'Pulls gently down to ♭3' },
    5: { name: 'Open', hint: 'Strong dominant pillar' },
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
 * listening/singing register (~G3 to G5, MIDI 55..79).
 */
export function pickComfortableTonic(notes, mode = 'major', avoidTonicMidi = null) {
  const rels = notes.map((n) => noteRelativeSemitone(n, mode));
  const minRel = Math.min(...rels);
  const maxRel = Math.max(...rels);

  // Ideal window: MIDI 55 (G3) to 79 (G5), tonic ideally around C4 (60)
  const lowBound = Math.max(55, 55 - minRel);
  const highBound = Math.min(67, 79 - maxRel);

  const candidates = [];
  for (let m = lowBound; m <= highBound; m++) {
    candidates.push(m);
  }
  if (candidates.length === 0) {
    return 60; // fallback C4
  }

  const filtered = avoidTonicMidi !== null && candidates.length > 1
    ? candidates.filter((m) => m !== avoidTonicMidi && Math.abs(m - avoidTonicMidi) !== 12)
    : candidates;

  const pool = filtered.length > 0 ? filtered : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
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
      case 5: return [{ degree: 5, octave }, { degree: 1, octave }];
      case 6: return [{ degree: 6, octave }, { degree: 5, octave }, { degree: 1, octave }];
      case 7: return [{ degree: 7, octave }, { degree: 1, octave: octave + 1 }];
      default: return [{ degree, octave }, { degree: 1, octave }];
    }
  }
  // Major mode (Benbassat functional resolution paths)
  switch (degree) {
    case 2: return [{ degree: 2, octave }, { degree: 1, octave }];
    case 3: return [{ degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
    case 4: return [{ degree: 4, octave }, { degree: 3, octave }, { degree: 2, octave }, { degree: 1, octave }];
    case 5: return [{ degree: 5, octave }, { degree: 1, octave }];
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
