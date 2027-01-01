import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildUserAttemptNotes,
  computeContour,
  degreeToMidi,
  deriveContourFromHeights,
  fitTonicToRegister,
  formatDegree,
  getKeyName,
  getResolutionPath,
  gradeDegreeAttempt,
  midiToFreq,
  noteRelativeSemitone,
  pickComfortableTonic,
  resolveClosestOctave,
} from '../src/theory.js';
import { LEVELS, getLevelById } from '../src/levels.js';
import { FAMILIAR_MELODIES, getFamiliarMelodiesForLevel } from '../src/melodies.js';
import { generateFreshMelody, pickMelodyForLevel } from '../src/generator.js';
import {
  buildProgressExport,
  createEmptyProgress,
  getDegreeWeights,
  getLevelMastery,
  getProgressOverview,
  getWeakestDegreesSummary,
  isLevelMastered,
  loadProgress,
  recordRoundResult,
} from '../src/progress.js';

test('levels: 11-level curriculum includes 1 vs 5 and 5·6·7·1 flash drills, stronger Major 1-7 drone, and two-stage minor', () => {
  assert.equal(LEVELS.length, 11);
  assert.deepEqual(
    LEVELS.map((l) => l.id),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  );

  const l3 = getLevelById(3);
  assert.equal(l3.slug, 'home-vs-open-flash');
  assert.equal(l3.taskType, 'flash-single');
  assert.deepEqual(l3.allowedDegrees, [1, 5]);
  assert.equal(l3.defaultDrone, true);
  assert.equal(l3.autoCadence, true);

  const l4 = getLevelById(4);
  assert.equal(l4.slug, 'home-vs-open');
  assert.deepEqual(l4.allowedDegrees, [1, 5]);
  assert.equal(l4.defaultDrone, true);
  assert.equal(l4.autoCadence, true);

  const l5 = getLevelById(5);
  assert.equal(l5.slug, 'core-pillars');
  assert.deepEqual(l5.allowedDegrees, [1, 3, 5]);

  const l7 = getLevelById(7);
  assert.equal(l7.slug, 'upper-scale-flash');
  assert.equal(l7.taskType, 'flash-single');
  assert.deepEqual(l7.allowedDegrees, [1, 5, 6, 7]);
  assert.equal(l7.defaultDrone, true);
  assert.equal(l7.autoCadence, true);

  const l8 = getLevelById(8);
  assert.equal(l8.slug, 'major-full');
  assert.equal(l8.droneVolume, 0.20);

  const l10 = getLevelById(10);
  assert.equal(l10.slug, 'minor-pentachord');
  assert.equal(l10.mode, 'minor');
  assert.deepEqual(l10.allowedDegrees, [1, 2, 3, 4, 5]);
  assert.equal(l10.defaultDrone, true);

  const l11 = getLevelById(11);
  assert.equal(l11.slug, 'minor-mode');
  assert.equal(l11.mode, 'minor');
  assert.deepEqual(l11.allowedDegrees, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(l11.defaultDrone, false);
});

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

test('theory: deriveContourFromHeights respects snap tolerance and direction', () => {
  assert.deepEqual(deriveContourFromHeights([0.5, 0.508, 0.72, 0.35, 0.35, 0.5]), [
    'same',
    'up',
    'down',
    'same',
    'up',
  ]);
  assert.deepEqual(deriveContourFromHeights([0.5]), []);
  assert.deepEqual(deriveContourFromHeights([0.5, 0.514], 0.015), ['same']);
  assert.deepEqual(deriveContourFromHeights([0.5, 0.516], 0.015), ['up']);
  assert.deepEqual(deriveContourFromHeights([0.5, 0.48], 0.015), ['down']);
});

test('theory: resolution paths always terminate on tonic 1 with stepwise 5 staircase', () => {
  for (const mode of ['major', 'minor']) {
    for (let deg = 1; deg <= 7; deg++) {
      const path = getResolutionPath(deg, 0, mode);
      assert.ok(path.length >= 1);
      assert.equal(path[0].degree, deg);
      assert.equal(path[path.length - 1].degree, 1);
    }
    assert.deepEqual(
      getResolutionPath(5, 0, mode).map((s) => s.degree),
      [5, 4, 3, 2, 1]
    );
    assert.deepEqual(
      getResolutionPath(5, -1, mode).map((s) => [s.degree, s.octave]),
      [[5, -1], [6, -1], [7, -1], [1, 0]]
    );
  }
});

test('theory: resolveClosestOctave and buildUserAttemptNotes preserve natural register and rhythm', () => {
  // Guessed degree 6 near low 7↓ (-1 octave) should resolve to octave -1, not 0
  assert.equal(resolveClosestOctave(6, { degree: 7, octave: -1 }, 'major'), -1);
  // Guessed degree 2 near high 1↑ (+1 octave) should resolve to octave 1
  assert.equal(resolveClosestOctave(2, { degree: 1, octave: 1 }, 'major'), 1);
  // Guessed degree 5 near 6 (0 octave) in minor should stay at octave 0
  assert.equal(resolveClosestOctave(5, { degree: 6, octave: 0 }, 'minor'), 0);

  const actual = [
    { degree: 5, octave: -1, beats: 0.5 },
    { degree: 1, octave: 0, beats: 1.5 },
    { degree: 7, octave: -1, beats: 1 },
    { degree: 2, octave: 1, beats: 2 },
  ];
  const attempt = buildUserAttemptNotes(actual, [5, 1, 6, null], 'major');

  assert.equal(attempt.length, 4);
  assert.deepEqual(attempt[0], {
    degree: 5,
    octave: -1,
    beats: 0.5,
    isCorrect: true,
    actualDegree: 5,
    actualOctave: -1,
  });
  assert.deepEqual(attempt[2], {
    degree: 6,
    octave: -1,
    beats: 1,
    isCorrect: false,
    actualDegree: 7,
    actualOctave: -1,
  });
  assert.equal(attempt[3].missing, true);
  assert.equal(attempt[3].beats, 2);
});

test('theory: gradeDegreeAttempt performs octave-agnostic grading and reports missed degrees', () => {
  const actual = [
    { degree: 5, octave: -1, beats: 1 },
    { degree: 1, octave: 0, beats: 1 },
    { degree: 6, octave: 0, beats: 1 },
    { degree: 7, octave: -1, beats: 2 },
  ];
  const grade = gradeDegreeAttempt(actual, [5, 1, 4, 7]);

  assert.equal(grade.correctCount, 3);
  assert.equal(grade.totalCount, 4);
  assert.equal(grade.accuracy, 0.75);
  assert.deepEqual(grade.missedIndices, [2]);
  assert.deepEqual(grade.missedDegrees, [6]);
  assert.deepEqual(grade.testedDegrees, [5, 1, 6, 7]);
  assert.equal(grade.perSlot[0].isCorrect, true);
  assert.equal(grade.perSlot[2].isCorrect, false);
});

test('melodies: 160-melody library satisfies all 9 level constraints including 30 bass lines', () => {
  assert.equal(FAMILIAR_MELODIES.length, 160);

  const ids = new Set();
  const seqs = new Set();
  let bassCount = 0;
  for (const melody of FAMILIAR_MELODIES) {
    assert.ok(!ids.has(melody.id), `Duplicate melody id: ${melody.id}`);
    ids.add(melody.id);
    const seqKey = `${melody.mode}:${melody.notes.map((nt) => nt.degree).join('-')}`;
    assert.ok(!seqs.has(seqKey), `Duplicate melody sequence for ${melody.id}: ${seqKey}`);
    seqs.add(seqKey);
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

      if (lvl.slug === 'home-vs-open') {
        assert.ok(melody.notes.some((nt) => nt.degree === 1), 'L3 familiar melody must contain 1');
        assert.ok(melody.notes.some((nt) => nt.degree === 5), 'L3 familiar melody must contain 5');
      }

      if (lvl.taskType === 'find-root' || lvl.taskType === 'root-then-transcribe') {
        assert.ok(
          melody.notes.some((nt) => nt.degree === 1),
          `${melody.id} in level ${lvlId} must contain tonic (1)`
        );
      }
    }

    if (melody.register === 'bass') {
      bassCount += 1;
      const bassTonic = pickComfortableTonic(melody.notes, melody.mode, null, 'bass');
      const bassMidis = melody.notes.map((nt) => degreeToMidi(bassTonic, nt.degree, nt.octave, melody.mode));
      assert.ok(
        Math.min(...bassMidis) >= 28 && Math.max(...bassMidis) <= 58,
        `${melody.id} bass pitch range out of bounds: ${Math.min(...bassMidis)}..${Math.max(...bassMidis)}`
      );
    } else {
      // Tonic picking keeps melody notes in comfortable register
      const tonic = pickComfortableTonic(melody.notes, melody.mode);
      const midis = melody.notes.map((nt) => degreeToMidi(tonic, nt.degree, nt.octave, melody.mode));
      assert.ok(Math.min(...midis) >= 48 && Math.max(...midis) <= 84, `${melody.id} pitch range unreasonable`);
    }
  }

  assert.equal(bassCount, 30, 'Expected exactly 30 curated bass lines');

  // Every multi-note level (1, 2, 4..10) must have a rich pool of familiar melodies and >= 4 bass lines
  for (const lvl of LEVELS) {
    if (lvl.taskType === 'flash-single') continue;
    const matches = getFamiliarMelodiesForLevel(lvl.id);
    assert.ok(matches.length >= 10, `Level ${lvl.id} only has ${matches.length} familiar melodies`);
    const levelBass = matches.filter((m) => m.register === 'bass');
    assert.ok(levelBass.length >= 4, `Level ${lvl.id} only has ${levelBass.length} bass lines`);
  }
});

test('theory: bass register tonic selection and Key-Lock octave fitting preserve pitch class', () => {
  const sample = [{ degree: 1, octave: 0, beats: 1 }, { degree: 5, octave: -1, beats: 1 }];
  for (let i = 0; i < 30; i++) {
    const t = pickComfortableTonic(sample, 'major', null, 'bass');
    assert.ok(t >= 33 && t <= 45, `Bass tonic ${t} outside A1..A2 (33..45)`);
    const avoided = pickComfortableTonic(sample, 'major', 60, 'bass'); // avoid C
    assert.notEqual(avoided % 12, 0, 'Should avoid same pitch class when switching from C4 to bass');
  }

  // fitTonicToRegister preserves pitch class across octaves
  const lockedBass = fitTonicToRegister(60, 'bass'); // C4 -> C2 (36)
  assert.equal(lockedBass, 36);
  assert.equal(lockedBass % 12, 60 % 12);

  const lockedMelody = fitTonicToRegister(38, 'melody'); // D2 -> D4 (62)
  assert.equal(lockedMelody, 62);
  assert.equal(lockedMelody % 12, 38 % 12);

  assert.equal(fitTonicToRegister(45, 'bass'), 45);
  assert.equal(fitTonicToRegister(55, 'melody'), 55);
});

test('generator: fresh bass grooves obey level constraints and register tagging', () => {
  for (const lvl of LEVELS) {
    for (let i = 0; i < 20; i++) {
      const m = generateFreshMelody(lvl.id, { register: 'bass' });
      assert.equal(m.register, 'bass');
      assert.equal(m.mode, lvl.mode);
      assert.ok(m.notes.length >= lvl.lengthRange[0] && m.notes.length <= lvl.lengthRange[1]);
      for (const nt of m.notes) {
        assert.ok(lvl.allowedDegrees.includes(nt.degree));
      }
      if (lvl.slug === 'home-vs-open') {
        assert.ok(m.notes.some((nt) => nt.degree === 1));
        assert.ok(m.notes.some((nt) => nt.degree === 5));
      }
      if (lvl.taskType === 'find-root' || lvl.taskType === 'root-then-transcribe') {
        assert.ok(m.notes.some((nt) => nt.degree === 1));
      }
    }
  }
});

test('generator: fresh melodies respect level degree pools, lengths, tonic rules, and adaptive options', () => {
  let p = createEmptyProgress();
  p = recordRoundResult(p, 5, 0.5, {
    missedDegrees: [6, 6, 7],
    testedDegrees: [1, 3, 5, 6, 6, 7],
    mode: 'major',
  });

  for (const lvl of LEVELS) {
    for (let i = 0; i < 40; i++) {
      const m = generateFreshMelody(lvl.id, { progress: p });
      assert.equal(m.mode, lvl.mode);
      assert.ok(m.notes.length >= lvl.lengthRange[0] && m.notes.length <= lvl.lengthRange[1]);

      for (const nt of m.notes) {
        assert.ok(lvl.allowedDegrees.includes(nt.degree));
        assert.ok(nt.beats > 0);
      }

      if (lvl.slug === 'home-vs-open') {
        assert.ok(m.notes.some((nt) => nt.degree === 1 && nt.octave === 0), 'L4 fresh melody must contain main 1 (octave 0)');
        assert.ok(m.notes.some((nt) => nt.degree === 5), 'L4 fresh melody must contain 5');
        assert.ok(!m.notes.some((nt) => nt.octave === 1), 'L4 fresh melody must avoid 5↔1↑ tonal-flip inversions');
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

test('generator: pickMelodyForLevel respects source selector and adaptive progress across all 11 levels', () => {
  const p = recordRoundResult(createEmptyProgress(), 10, 0.6, {
    missedDegrees: [6],
    testedDegrees: [1, 3, 5, 6, 7],
    mode: 'minor',
  });

  for (const lvl of LEVELS) {
    const fam = pickMelodyForLevel(lvl.id, 'familiar', [], { progress: p });
    assert.equal(fam.mode, lvl.mode);
    if (lvl.taskType === 'flash-single') {
      assert.equal(fam.notes.length, 1);
      assert.ok(lvl.allowedDegrees.includes(fam.notes[0].degree));
    } else {
      assert.equal(fam.isFamiliar, true);
    }

    const fresh = pickMelodyForLevel(lvl.id, 'fresh', [], { progress: p });
    assert.equal(fresh.isFamiliar, false);
    assert.equal(fresh.mode, lvl.mode);
  }

  // Adaptive 'mixed' mode works cleanly at both low and high mastery
  let mastered = createEmptyProgress();
  for (let i = 0; i < 7; i++) {
    mastered = recordRoundResult(mastered, 8, 1.0, { mode: 'major' });
  }
  assert.ok(getLevelMastery(mastered, 8) >= 60);
  const lowMixed = pickMelodyForLevel(8, 'mixed', [], { progress: createEmptyProgress() });
  const highMixed = pickMelodyForLevel(8, 'mixed', [], { progress: mastered });
  assert.equal(lowMixed.mode, 'major');
  assert.equal(highMixed.mode, 'major');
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

test('progress: per-mode degreeStats, adaptive weights, weakest summary, and v1 migration', () => {
  let p = createEmptyProgress();
  p = recordRoundResult(p, 5, 0.6, {
    missedDegrees: [6, 6],
    testedDegrees: [1, 3, 5, 6, 6],
    mode: 'major',
  });

  const majorWeights = getDegreeWeights(p, 'major', [1, 2, 3, 4, 5, 6, 7]);
  const minorWeights = getDegreeWeights(p, 'minor', [1, 2, 3, 4, 5, 6, 7]);

  assert.ok(majorWeights[6] > 1.0 && majorWeights[6] <= 2.6, 'Missed degree should receive bounded boost');
  assert.equal(majorWeights[1], 1.0);
  assert.equal(minorWeights[6], 1.0, 'Minor weights must stay isolated from major misses');

  const weakest = getWeakestDegreesSummary(p, 'major', 3);
  assert.equal(weakest.length, 1);
  assert.equal(weakest[0].degree, 6);
  assert.equal(weakest[0].missed, 2);

  // Backwards-compatible v1 -> v4 migration
  const legacyV1Save = {
    currentLevelId: 3,
    streak: 2,
    bestStreak: 4,
    totalCompleted: 12,
    settings: { source: 'familiar' },
    levels: {
      1: { attempts: 5, perfect: 5, recentScores: [1, 1, 1, 1, 1] },
      3: { attempts: 2, perfect: 0, recentScores: [0.5, 0.5] },
      5: { attempts: 4, perfect: 2, recentScores: [0.8, 1] },
    },
    history: [{ ts: 1, levelId: 5, accuracy: 0.8, mode: 'major', title: 'Old L5' }],
  };
  const migratedV1 = loadProgress({ getItem: () => JSON.stringify(legacyV1Save) });
  assert.equal(migratedV1.schemaVersion, 4);
  assert.equal(migratedV1.currentLevelId, 3);
  assert.equal(migratedV1.settings.source, 'familiar');
  assert.equal(migratedV1.levels[1].perfect, 5);
  assert.equal(migratedV1.levels[3].attempts, 0);
  assert.equal(migratedV1.levels[4].attempts, 0);
  assert.equal(migratedV1.levels[5].attempts, 2);
  assert.equal(migratedV1.levels[7].attempts, 0);
  assert.equal(migratedV1.levels[8].perfect, 2);
  assert.equal(migratedV1.levels[11].attempts, 0);
  assert.equal(migratedV1.history[0].levelId, 8);

  // Backwards-compatible v3 -> v4 migration (preserves L1..L6, inserts L7 5·6·7·1 flash, shifts L7..L10 -> L8..L11)
  const legacyV3Save = {
    schemaVersion: 3,
    currentLevelId: 7,
    streak: 0,
    bestStreak: 22,
    totalCompleted: 248,
    levels: {
      1: { attempts: 9, perfect: 7, recentScores: [1, 1, 1, 1, 1] },
      6: { attempts: 69, perfect: 32, recentScores: [1, 0.86, 0.75, 1] },
      7: { attempts: 44, perfect: 13, recentScores: [0.6, 0.5, 0.7, 0.6] },
    },
    history: [
      { ts: 1, levelId: 6, accuracy: 1, mode: 'major', title: 'Yankee Doodle' },
      { ts: 2, levelId: 7, accuracy: 0.6, mode: 'major', title: 'Old L7' },
    ],
  };
  const migratedV3 = loadProgress({ getItem: () => JSON.stringify(legacyV3Save) });
  assert.equal(migratedV3.schemaVersion, 4);
  assert.equal(migratedV3.currentLevelId, 7); // Unmastered old L7 lands on new L7 5·6·7·1 flash warm-up
  assert.equal(migratedV3.levels[6].perfect, 32);
  assert.equal(migratedV3.levels[7].attempts, 0);
  assert.equal(migratedV3.levels[8].attempts, 44);
  assert.equal(migratedV3.levels[8].perfect, 13);
  assert.equal(migratedV3.history[0].levelId, 6);
  assert.equal(migratedV3.history[1].levelId, 8);
  assert.equal(migratedV3.degreeStats.major[6].missed, 0);
  assert.equal(migratedV3.degreeStats.minor[3].seen, 0);
});

test('progress: history capping (120), confusion/register tracking, export, and getProgressOverview metrics', () => {
  let p = createEmptyProgress();
  const emptyOverview = getProgressOverview(p);
  assert.equal(emptyOverview.totalCompleted, 0);
  assert.equal(emptyOverview.overallAccuracy, null);
  assert.equal(emptyOverview.todayCount, 0);
  assert.equal(emptyOverview.masteredCount, 0);
  assert.equal(emptyOverview.totalLevels, 11);
  assert.equal(emptyOverview.levelRows.length, 11);
  assert.equal(emptyOverview.recentHistory.length, 0);

  const nowTs = new Date(2026, 5, 15, 14, 0, 0).getTime();
  const yesterdayTs = new Date(2026, 5, 14, 22, 0, 0).getTime();

  // Record 125 rounds (5 yesterday, 120 today) to verify 120-entry cap & todayCount
  for (let i = 0; i < 5; i++) {
    p = recordRoundResult(p, 1, 1.0, {
      ts: yesterdayTs + i * 1000,
      mode: 'major',
      register: 'melody',
      correctCount: 5,
      totalCount: 5,
      title: `Yesterday ${i}`,
    });
  }
  for (let i = 0; i < 120; i++) {
    const isPerfect = i % 2 === 0;
    p = recordRoundResult(p, 6, isPerfect ? 1.0 : 0.6, {
      ts: nowTs + i * 1000,
      mode: 'major',
      register: i % 3 === 0 ? 'bass' : 'melody',
      correctCount: isPerfect ? 5 : 3,
      totalCount: 5,
      missedDegrees: isPerfect ? [] : [6],
      testedDegrees: [1, 3, 5, 6],
      confusionPairs: isPerfect ? [] : [{ expected: 6, entered: 5 }],
      title: `Today ${i}`,
    });
  }

  assert.equal(p.history.length, 120, 'History must be capped to last 120 rounds');
  assert.equal(p.history[0].title, 'Today 0');
  assert.equal(p.history[119].title, 'Today 119');
  assert.equal(p.confusion.major['6->5'], 60);
  assert.equal(p.registerStats.bass.attempts, 40);
  assert.equal(p.registerStats.melody.attempts, 85);

  const exported = buildProgressExport(p);
  assert.equal(exported.summary.totalCompleted, 125);
  assert.equal(exported.confusion.major['6->5'], 60);
  assert.equal(exported.recentHistory.length, 60);

  const overview = getProgressOverview(p, nowTs + 150000);
  assert.equal(overview.totalCompleted, 125);
  assert.equal(overview.todayCount, 120);
  assert.equal(overview.masteredCount, 1); // Level 1 mastered with 5 perfect rounds
  assert.equal(overview.overallAccuracy, 80); // 60x 1.0 + 60x 0.6 = 0.80
  assert.equal(overview.recentHistory.length, 20);
  assert.equal(overview.recentHistory[0].title, 'Today 100');

  const l1Row = overview.levelRows.find((r) => r.id === 1);
  assert.equal(l1Row.mastered, true);
  assert.equal(l1Row.perfect, 5);

  const deg6 = overview.degreeProfile.major.find((d) => d.degree === 6);
  assert.equal(deg6.seen, 120);
  assert.equal(deg6.missed, 60);
  assert.equal(deg6.accuracyPct, 50);
  assert.equal(deg6.isFocus, true);

  const minorDeg6 = overview.degreeProfile.minor.find((d) => d.degree === 6);
  assert.equal(minorDeg6.seen, 0);
  assert.equal(minorDeg6.accuracyPct, null);
  assert.equal(minorDeg6.isFocus, false);

  // Fallback overallAccuracy from levels[*].recentScores when history is empty (legacy save)
  const legacyOnlyScores = {
    ...createEmptyProgress(),
    levels: {
      ...createEmptyProgress().levels,
      1: { attempts: 2, perfect: 1, recentScores: [1.0, 0.5] },
    },
    history: [],
  };
  assert.equal(getProgressOverview(legacyOnlyScores).overallAccuracy, 75);
});
