import { LEVELS, getLevelById } from './levels.js';

const STORAGE_KEY = 'ear-melody-progress-v1';
const MAX_HISTORY = 120;

function createEmptyDegreeMap() {
  const map = {};
  for (let d = 1; d <= 7; d++) {
    map[d] = { seen: 0, missed: 0, lastMissedAt: 0 };
  }
  return map;
}

function mergeDegreeMap(baseMap, savedMap) {
  const merged = {};
  for (let d = 1; d <= 7; d++) {
    merged[d] = {
      ...baseMap[d],
      ...((savedMap && savedMap[d]) || {}),
    };
  }
  return merged;
}

/**
 * Default persisted progress structure.
 * Tracks rolling accuracy, clean completions (100% rounds), streak, settings,
 * per-mode scale-degree miss statistics, and recent round history.
 */
export function createEmptyProgress() {
  const levels = {};
  for (const lvl of LEVELS) {
    levels[lvl.id] = {
      attempts: 0,
      perfect: 0,
      recentScores: [], // last 8 accuracy ratios (0..1)
    };
  }
  return {
    schemaVersion: 4,
    currentLevelId: 1,
    streak: 0,
    bestStreak: 0,
    totalCompleted: 0,
    settings: {
      source: 'mixed', // 'familiar' | 'fresh' | 'mixed'
      showFamiliarTitle: false, // false = Hidden, true = Shown
      speed: 1.0, // 0.75 | 1.0 | 1.2
      loop: false,
      theme: 'light', // 'light' | 'dark'
      newKeyEachRound: true,
    },
    levels,
    degreeStats: {
      major: createEmptyDegreeMap(),
      minor: createEmptyDegreeMap(),
    },
    confusion: {
      major: {},
      minor: {},
    },
    registerStats: {
      melody: { attempts: 0, correct: 0, total: 0 },
      bass: { attempts: 0, correct: 0, total: 0 },
    },
    history: [],
  };
}

export function loadProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createEmptyProgress();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);

    const version = parsed.schemaVersion || 1;
    let levels = { ...base.levels };
    let currentLevelId = parsed.currentLevelId ?? 1;
    let history = Array.isArray(parsed.history) ? parsed.history.slice(-MAX_HISTORY) : [];

    const emptyLevel = () => ({ attempts: 0, perfect: 0, recentScores: [] });

    // Start from saved levels
    if (parsed.levels) {
      levels = { ...base.levels, ...parsed.levels };
    }

    // Step 1: v1 -> v2 (inserted 1·5 phrases at L3, shifting old L3..L8 -> L4..L9)
    if (version < 2 && parsed.levels) {
      const nextLevels = {};
      for (const lvl of LEVELS) nextLevels[lvl.id] = emptyLevel();
      if (levels[1]) nextLevels[1] = levels[1];
      if (levels[2]) nextLevels[2] = levels[2];
      for (let k = 3; k <= 8; k++) {
        if (levels[k]) nextLevels[k + 1] = levels[k];
      }
      const hadOldL3Perfect = (levels[3]?.perfect || 0) > 0;
      if (currentLevelId >= 3) {
        currentLevelId = currentLevelId === 3 && !hadOldL3Perfect
          ? 3
          : Math.min(LEVELS.length, currentLevelId + 1);
      }
      history = history.map((item) => (
        item && item.levelId >= 3 ? { ...item, levelId: Math.min(LEVELS.length, item.levelId + 1) } : item
      ));
      levels = nextLevels;
    }

    // Step 2: v2 -> v3 (inserted Single-Note 1 vs 5 Flash Drill at L3, shifting old L3..L9 -> L4..L10)
    if (version < 3 && parsed.levels) {
      const nextLevels = {};
      for (const lvl of LEVELS) nextLevels[lvl.id] = emptyLevel();
      if (levels[1]) nextLevels[1] = levels[1];
      if (levels[2]) nextLevels[2] = levels[2];
      for (let k = 3; k <= 9; k++) {
        if (levels[k]) nextLevels[k + 1] = levels[k];
      }
      const oldL3Mastered = (levels[3]?.perfect || 0) >= 5;
      if (currentLevelId >= 3) {
        currentLevelId = currentLevelId === 3 && !oldL3Mastered
          ? 3 // Land learners working on 1·5 right onto the new Single-Note 1 vs 5 warm-up
          : Math.min(LEVELS.length, currentLevelId + 1);
      }
      history = history.map((item) => (
        item && item.levelId >= 3 ? { ...item, levelId: Math.min(LEVELS.length, item.levelId + 1) } : item
      ));
      levels = nextLevels;
    }

    // Step 3: v3 -> v4 (inserted Single-Note 5·6·7·1 Flash Drill at L7, shifting old L7..L10 -> L8..L11)
    if (version < 4 && parsed.levels) {
      const nextLevels = {};
      for (const lvl of LEVELS) nextLevels[lvl.id] = emptyLevel();
      for (let k = 1; k <= 6; k++) {
        if (levels[k]) nextLevels[k] = levels[k];
      }
      for (let k = 7; k <= 10; k++) {
        if (levels[k]) nextLevels[k + 1] = levels[k];
      }
      const oldL7Entry = levels[7];
      const oldL7Avg = oldL7Entry?.recentScores?.length
        ? oldL7Entry.recentScores.reduce((a, b) => a + b, 0) / oldL7Entry.recentScores.length
        : 0;
      const oldL7Mastered = (oldL7Entry?.perfect || 0) >= 7 && oldL7Avg >= 0.85;
      if (currentLevelId >= 7) {
        currentLevelId = currentLevelId === 7 && !oldL7Mastered
          ? 7 // Land learners working on Major 1-7 onto the new 5·6·7·1 flash warm-up
          : Math.min(LEVELS.length, currentLevelId + 1);
      }
      history = history.map((item) => (
        item && item.levelId >= 7 ? { ...item, levelId: Math.min(LEVELS.length, item.levelId + 1) } : item
      ));
      levels = nextLevels;
    }

    return {
      ...base,
      ...parsed,
      schemaVersion: 4,
      currentLevelId,
      settings: {
        ...base.settings,
        ...(parsed.settings || {}),
      },
      levels,
      degreeStats: {
        major: mergeDegreeMap(base.degreeStats.major, parsed.degreeStats?.major),
        minor: mergeDegreeMap(base.degreeStats.minor, parsed.degreeStats?.minor),
      },
      confusion: {
        major: { ...(parsed.confusion?.major || {}) },
        minor: { ...(parsed.confusion?.minor || {}) },
      },
      registerStats: {
        melody: { ...base.registerStats.melody, ...(parsed.registerStats?.melody || {}) },
        bass: { ...base.registerStats.bass, ...(parsed.registerStats?.bass || {}) },
      },
      history,
    };
  } catch {
    return base;
  }
}

export function saveProgress(progress, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Record a completed round for a level, optionally updating per-degree miss stats
 * and appending to the capped 40-round history log.
 * @param {object} progress
 * @param {number} levelId
 * @param {number} accuracy - 0..1
 * @param {object} [details]
 * @param {number[]} [details.missedDegrees] - Scale degrees (1..7) missed in this round
 * @param {number[]} [details.testedDegrees] - All scale degrees (1..7) tested in this round
 * @param {'major'|'minor'} [details.mode] - Scale mode override
 * @param {number} [details.ts] - Timestamp override (ms)
 * @param {string} [details.title] - Melody title or phrase label
 */
export function recordRoundResult(progress, levelId, accuracy, details = {}) {
  const next = structuredClone(progress);
  const entry = next.levels[levelId] || { attempts: 0, perfect: 0, recentScores: [] };

  entry.attempts += 1;
  const isPerfect = accuracy >= 0.999;
  if (isPerfect) {
    entry.perfect += 1;
    next.streak += 1;
    if (next.streak > next.bestStreak) next.bestStreak = next.streak;
  } else {
    next.streak = 0;
  }

  entry.recentScores = [...entry.recentScores, accuracy].slice(-8);
  next.levels[levelId] = entry;
  next.totalCompleted += 1;

  // Update per-mode degree statistics when provided (backwards-compatible if omitted)
  const mode = details?.mode || getLevelById(levelId).mode || 'major';
  if (!next.degreeStats) {
    next.degreeStats = {
      major: createEmptyDegreeMap(),
      minor: createEmptyDegreeMap(),
    };
  }
  const modeStats = mergeDegreeMap(createEmptyDegreeMap(), next.degreeStats[mode]);

  const hasTested = Array.isArray(details?.testedDegrees);
  if (hasTested) {
    for (const deg of details.testedDegrees) {
      if (deg >= 1 && deg <= 7) {
        modeStats[deg].seen += 1;
      }
    }
  }

  if (Array.isArray(details?.missedDegrees)) {
    for (const deg of details.missedDegrees) {
      if (deg >= 1 && deg <= 7) {
        modeStats[deg].missed += 1;
        modeStats[deg].lastMissedAt = next.totalCompleted;
        if (!hasTested) {
          modeStats[deg].seen = Math.max(modeStats[deg].seen + 1, modeStats[deg].missed);
        }
      }
    }
  }

  next.degreeStats[mode] = modeStats;

  // Record exact degree confusion pairs (actual->entered) for coaching analysis
  if (!next.confusion) {
    next.confusion = { major: {}, minor: {} };
  }
  if (!next.confusion[mode]) {
    next.confusion[mode] = {};
  }
  const missedPairs = [];
  if (Array.isArray(details?.confusionPairs)) {
    for (const pair of details.confusionPairs) {
      if (!pair || !pair.expected || !pair.entered || pair.expected === pair.entered) continue;
      const key = `${pair.expected}->${pair.entered}`;
      next.confusion[mode][key] = (next.confusion[mode][key] || 0) + 1;
      missedPairs.push(key);
    }
  }

  // Record register accuracy (melody vs bass)
  const reg = details?.register === 'bass' ? 'bass' : 'melody';
  if (!next.registerStats) {
    next.registerStats = {
      melody: { attempts: 0, correct: 0, total: 0 },
      bass: { attempts: 0, correct: 0, total: 0 },
    };
  }
  const regStat = next.registerStats[reg] || { attempts: 0, correct: 0, total: 0 };
  regStat.attempts += 1;
  if (Number.isFinite(details?.correctCount) && Number.isFinite(details?.totalCount)) {
    regStat.correct += details.correctCount;
    regStat.total += details.totalCount;
  } else {
    regStat.correct += accuracy >= 0.999 ? 1 : 0;
    regStat.total += 1;
  }
  next.registerStats[reg] = regStat;

  const existingHistory = Array.isArray(next.history) ? next.history : [];
  const historyEntry = {
    ts: details?.ts || Date.now(),
    levelId,
    accuracy: Number(accuracy.toFixed(3)),
    mode,
    register: reg,
    title: details?.title || '',
  };
  if (missedPairs.length > 0) {
    historyEntry.misses = missedPairs;
  }
  next.history = [
    ...existingHistory,
    historyEntry,
  ].slice(-MAX_HISTORY);

  return next;
}

/**
 * Build a clean, compact JSON export of the learner's full progress for
 * coaching review and curriculum adaptation.
 */
export function buildProgressExport(progress) {
  const overview = getProgressOverview(progress);
  return {
    exportedAt: new Date().toISOString(),
    schemaVersion: progress.schemaVersion || 4,
    summary: {
      totalCompleted: overview.totalCompleted,
      overallAccuracyPct: overview.overallAccuracy,
      streak: overview.streak,
      bestStreak: overview.bestStreak,
      masteredCount: overview.masteredCount,
      totalLevels: overview.totalLevels,
      currentLevelId: progress.currentLevelId,
    },
    levels: overview.levelRows.map((row) => ({
      id: row.id,
      name: row.shortName,
      attempts: row.attempts,
      perfect: row.perfect,
      goal: row.goal,
      recentAccuracyPct: row.recentAccuracy,
      masteryPct: row.mastery,
    })),
    degreeStats: progress.degreeStats,
    confusion: progress.confusion || { major: {}, minor: {} },
    registerStats: progress.registerStats || {
      melody: { attempts: 0, correct: 0, total: 0 },
      bass: { attempts: 0, correct: 0, total: 0 },
    },
    recentHistory: (progress.history || []).slice(-60),
  };
}

/**
 * Compute adaptive sampling weights (1.0 .. 2.6) per scale degree for a given mode,
 * combining smoothed miss rate with gentle recency spacing decay.
 */
export function getDegreeWeights(progress, mode = 'major', allowedDegrees = [1, 2, 3, 4, 5, 6, 7]) {
  const weights = {};
  const modeStats = progress?.degreeStats?.[mode];
  const totalCompleted = progress?.totalCompleted || 0;

  for (const deg of allowedDegrees) {
    const stat = modeStats?.[deg];
    if (!stat || !stat.missed) {
      weights[deg] = 1.0;
      continue;
    }

    const smoothedMissRate = stat.missed / (Math.max(stat.seen, stat.missed) + 2);
    const roundsSince = stat.lastMissedAt > 0
      ? Math.max(0, totalCompleted - stat.lastMissedAt)
      : 12;
    const recencyFactor = Math.exp(-roundsSince / 12);
    const boost = Math.min(1.6, smoothedMissRate * 2.2 * (0.55 + 0.45 * recencyFactor));
    weights[deg] = Number((1 + boost).toFixed(3));
  }

  return weights;
}

/**
 * Return the learner's weakest scale degrees for a mode, sorted highest miss rate first.
 */
export function getWeakestDegreesSummary(progress, mode = 'major', limit = 3) {
  const modeStats = progress?.degreeStats?.[mode];
  if (!modeStats) return [];

  const items = [];
  for (let d = 1; d <= 7; d++) {
    const stat = modeStats[d];
    if (!stat || stat.missed === 0) continue;
    const seen = Math.max(stat.seen, stat.missed);
    const accuracy = Math.max(0, Math.min(1, (seen - stat.missed) / seen));
    items.push({
      degree: d,
      seen,
      missed: stat.missed,
      accuracy,
    });
  }

  items.sort((a, b) => a.accuracy - b.accuracy || b.missed - a.missed);
  return items.slice(0, limit);
}

/**
 * Compute level mastery percentage (0..100) from perfect completions and rolling accuracy.
 */
export function getLevelMastery(progress, levelId) {
  const lvl = LEVELS.find((l) => l.id === levelId);
  const goal = lvl ? lvl.masteryGoal : 5;
  const entry = progress.levels[levelId];
  if (!entry || entry.attempts === 0) return 0;

  const avgRecent = entry.recentScores.length > 0
    ? entry.recentScores.reduce((a, b) => a + b, 0) / entry.recentScores.length
    : 0;

  // Combines volume toward goal (up to 65%) and quality/accuracy (up to 35%)
  // Achieving `goal` perfect rounds cleanly reaches 100%
  if (entry.perfect >= goal && avgRecent >= 0.85) return 100;

  const volumeScore = Math.min(1, entry.perfect / goal) * 70;
  const accuracyScore = avgRecent * 30;
  return Math.min(99, Math.round(volumeScore + accuracyScore));
}

export function isLevelMastered(progress, levelId) {
  return getLevelMastery(progress, levelId) >= 100;
}

/**
 * Aggregate holistic progress data for the active-level milestone strip
 * and the Progress Monitor modal.
 */
export function getProgressOverview(progress, nowTs = Date.now()) {
  const history = Array.isArray(progress?.history) ? progress.history : [];
  const totalCompleted = progress?.totalCompleted || 0;
  const streak = progress?.streak || 0;
  const bestStreak = progress?.bestStreak || 0;

  const levelRows = LEVELS.map((lvl) => {
    const entry = progress?.levels?.[lvl.id] || { attempts: 0, perfect: 0, recentScores: [] };
    const recentScores = Array.isArray(entry.recentScores) ? entry.recentScores : [];
    const recentAccuracy = recentScores.length > 0
      ? Math.round((recentScores.reduce((a, b) => a + b, 0) / recentScores.length) * 100)
      : null;
    const mastery = getLevelMastery(progress, lvl.id);
    const mastered = mastery >= 100;

    return {
      id: lvl.id,
      shortName: lvl.shortName,
      title: lvl.title,
      mode: lvl.mode,
      attempts: entry.attempts || 0,
      perfect: entry.perfect || 0,
      goal: lvl.masteryGoal,
      recentAccuracy,
      mastery,
      mastered,
    };
  });

  const masteredCount = levelRows.filter((row) => row.mastered).length;

  let overallAccuracy = null;
  if (history.length > 0) {
    const avg = history.reduce((sum, item) => sum + (item.accuracy || 0), 0) / history.length;
    overallAccuracy = Math.round(avg * 100);
  } else {
    const fallbackScores = Object.values(progress?.levels || {}).flatMap((entry) =>
      Array.isArray(entry?.recentScores) ? entry.recentScores : []
    );
    if (fallbackScores.length > 0) {
      const avg = fallbackScores.reduce((sum, s) => sum + s, 0) / fallbackScores.length;
      overallAccuracy = Math.round(avg * 100);
    }
  }

  const refDate = new Date(nowTs);
  const todayCount = history.filter((item) => {
    if (!item || !item.ts) return false;
    const d = new Date(item.ts);
    return d.getFullYear() === refDate.getFullYear()
      && d.getMonth() === refDate.getMonth()
      && d.getDate() === refDate.getDate();
  }).length;

  const buildModeProfile = (mode) => {
    const modeStats = progress?.degreeStats?.[mode] || {};
    const weakSet = new Set(getWeakestDegreesSummary(progress, mode, 3).map((w) => w.degree));
    const list = [];
    for (let d = 1; d <= 7; d++) {
      const stat = modeStats[d] || { seen: 0, missed: 0 };
      const missed = stat.missed || 0;
      const seen = Math.max(stat.seen || 0, missed);
      const accuracyPct = seen > 0
        ? Math.round(Math.max(0, Math.min(1, (seen - missed) / seen)) * 100)
        : null;
      list.push({
        degree: d,
        seen,
        missed,
        accuracyPct,
        isFocus: weakSet.has(d),
      });
    }
    return list;
  };

  return {
    totalCompleted,
    streak,
    bestStreak,
    masteredCount,
    totalLevels: LEVELS.length,
    overallAccuracy,
    todayCount,
    levelRows,
    degreeProfile: {
      major: buildModeProfile('major'),
      minor: buildModeProfile('minor'),
    },
    recentHistory: history.slice(-20),
  };
}
