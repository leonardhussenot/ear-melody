import { LEVELS, getLevelById } from './levels.js';

const STORAGE_KEY = 'ear-melody-progress-v1';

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
 * and per-mode scale-degree miss statistics for adaptive spaced practice.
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
    currentLevelId: 1,
    streak: 0,
    bestStreak: 0,
    totalCompleted: 0,
    settings: {
      source: 'mixed', // 'familiar' | 'fresh' | 'mixed'
      showFamiliarTitle: false, // false = Blind, true = Audiate by Title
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
  };
}

export function loadProgress(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createEmptyProgress();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    return {
      ...base,
      ...parsed,
      settings: {
        ...base.settings,
        ...(parsed.settings || {}),
      },
      levels: {
        ...base.levels,
        ...(parsed.levels || {}),
      },
      degreeStats: {
        major: mergeDegreeMap(base.degreeStats.major, parsed.degreeStats?.major),
        minor: mergeDegreeMap(base.degreeStats.minor, parsed.degreeStats?.minor),
      },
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
 * Record a completed round for a level, optionally updating per-degree miss stats.
 * @param {object} progress
 * @param {number} levelId
 * @param {number} accuracy - 0..1
 * @param {object} [details]
 * @param {number[]} [details.missedDegrees] - Scale degrees (1..7) missed in this round
 * @param {number[]} [details.testedDegrees] - All scale degrees (1..7) tested in this round
 * @param {'major'|'minor'} [details.mode] - Scale mode override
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
  return next;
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
