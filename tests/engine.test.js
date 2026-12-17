import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeContour,
  degreeToMidi,
  formatDegree,
  getKeyName,
  getResolutionPath,
  midiToFreq,
  noteRelativeSemitone,
  pickComfortableTonic,
} from '../src/theory.js';
import { LEVELS, getLevelById } from '../src/levels.js';
import { FAMILIAR_MELODIES, getFamiliarMelodiesForLevel } from '../src/melodies.js';
import { generateFreshMelody, pickMelodyForLevel } from '../src/generator.js';
import {
  createEmptyProgress,
  getLevelMastery,
  isLevelMastered,
  recordRoundResult,
} from '../src/progress.js';

test('theory: midiToFreq and degreeToMidi are accurate in major and minor', () => {
  assert.equal(Math.round(midiToFreq(69)), 440);
  // C major: 1=60, 3=64, 5=67, 7=71
  assert.equal(degreeToMidi(60, 1, 0, 'major'), 60);
  assert.equal(degreeToMidi(60, 3, 0, 'major'), 64);
  assert.equal(degreeToMidi(60, 5, 0, 'major'), 67);
  assert.equal(degreeToMidi(60, 7, -1, 'major'), 59);
  assert.equal(degreeToMidi(60, 1, 1, 'major'), 72);

  // A minor (tonic 57): 1=57, b3=60, 5=64, b6=65, b7=67
  assert.equal(degreeToMidi(57, 3, 0, 'minor'), 60);
  assert.equal(degreeToMidi(57, 6, 0, 'minor'), 65);
  assert.equal(degreeToMidi(57, 7, 0, 'minor'), 67);
  assert.equal(getKeyName(60, 'major'), 'C major');
  assert.equal(formatDegree(3, 'minor'), '♭3');
  assert.equal(formatDegree(5, 'major', -1, true), '5↓');
});

test('theory: contour calculation handles octaves, repeats, and leaps', () => {
  const notes = [
    { degree: 5, octave: -1, beats: 1 },
    { degree: 5, octave: -1, beats: 1 },
    { degree: 1, octave: 0, beats: 1 },
    { degree: 7, octave: -1, beats: 1 },
  ];
  assert.deepEqual(computeContour(notes, 'major'), ['same', 'up', 'down']);
});

test('theory: resolution paths always terminate on tonic 1', () => {
  for (const mode of ['major', 'minor']) {
    for (let deg = 1; deg <= 7; deg++) {
      const path = getResolutionPath(deg, 0, mode);
      assert.ok(path.length >= 1);
      assert.equal(path[0].degree, deg);
      assert.equal(path[path.length - 1].degree, 1);
    }
  }
});

test('melodies: every familiar melody satisfies its assigned level constraints and stays <= 9 notes', () => {
  assert.ok(FAMILIAR_MELODIES.length >= 25, 'Should have a rich library of familiar melodies');

  for (const melody of FAMILIAR_MELODIES) {
    assert.ok(melody.notes.length >= 4 && melody.notes.length <= 9, `${melody.id} length ${melody.notes.length} out of range`);

    for (const lvlId of melody.levels) {
      const lvl = getLevelById(lvlId);
      assert.equal(melody.mode, lvl.mode, `${melody.id} mode mismatch for level ${lvlId}`);

      if (lvl.taskType === 'transcribe' || lvl.taskType === 'root-then-transcribe') {
        for (const nt of melody.notes) {
          assert.ok(
            lvl.allowedDegrees.includes(nt.degree),
            `${melody.id} has degree ${nt.degree} not allowed in level ${lvlId}`
          );
        }
      }

      if (lvl.taskType === 'find-root' || lvl.taskType === 'root-then-transcribe') {
        assert.ok(
          melody.notes.some((nt) => nt.degree === 1),
          `${melody.id} in level ${lvlId} must contain tonic (1)`
        );
      }
    }

    // Tonic picking keeps notes in comfortable register
    const tonic = pickComfortableTonic(melody.notes, melody.mode);
    const midis = melody.notes.map((nt) => degreeToMidi(tonic, nt.degree, nt.octave, melody.mode));
    assert.ok(Math.min(...midis) >= 48 && Math.max(...midis) <= 84, `${melody.id} pitch range unreasonable`);
  }

  // Every level must have multiple familiar melodies
  for (const lvl of LEVELS) {
    const matches = getFamiliarMelodiesForLevel(lvl.id);
    assert.ok(matches.length >= 5, `Level ${lvl.id} only has ${matches.length} familiar melodies`);
  }
});

test('generator: fresh melodies respect level degree pools, lengths, and tonic rules', () => {
  for (const lvl of LEVELS) {
    for (let i = 0; i < 40; i++) {
      const m = generateFreshMelody(lvl.id);
      assert.equal(m.mode, lvl.mode);
      assert.ok(m.notes.length >= lvl.lengthRange[0] && m.notes.length <= lvl.lengthRange[1]);

      for (const nt of m.notes) {
        assert.ok(lvl.allowedDegrees.includes(nt.degree));
        assert.ok(nt.beats > 0);
      }

      if (lvl.taskType === 'find-root' || lvl.taskType === 'root-then-transcribe') {
        assert.ok(m.notes.some((nt) => nt.degree === 1), `Level ${lvl.id} fresh melody missing tonic 1`);
      }

      if (lvl.taskType === 'contour') {
        const semis = m.notes.map((nt) => noteRelativeSemitone(nt, m.mode));
        assert.ok(!semis.every((s) => s === semis[0]), 'Contour melody must not be completely flat');
      }
    }
  }
});

test('generator: pickMelodyForLevel respects source selector', () => {
  for (let i = 0; i < 10; i++) {
    const fam = pickMelodyForLevel(5, 'familiar', []);
    assert.equal(fam.isFamiliar, true);
    const fresh = pickMelodyForLevel(5, 'fresh', []);
    assert.equal(fresh.isFamiliar, false);
  }
});

test('progress: mastery tracking climbs smoothly and unlocks mastery at goal', () => {
  let p = createEmptyProgress();
  assert.equal(getLevelMastery(p, 1), 0);
  assert.equal(isLevelMastered(p, 1), false);

  p = recordRoundResult(p, 1, 0.5);
  assert.equal(p.streak, 0);
  assert.ok(getLevelMastery(p, 1) > 0 && getLevelMastery(p, 1) < 100);

  for (let i = 0; i < 5; i++) {
    p = recordRoundResult(p, 1, 1.0);
  }
  assert.equal(p.streak, 5);
  assert.equal(p.bestStreak, 5);
  assert.equal(getLevelMastery(p, 1), 100);
  assert.equal(isLevelMastered(p, 1), true);
});
