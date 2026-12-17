import { LEVELS } from './levels.js';

const STORAGE_KEY = 'ear-melody-progress-v1';

/**
 * Default persisted progress structure.
 * Tracks rolling accuracy, clean completions (100% rounds), streak, and settings.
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
 * Record a completed round for a level.
 * @param {object} progress
 * @param {number} levelId
 * @param {number} accuracy - 0..1
 */
export function recordRoundResult(progress, levelId, accuracy) {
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
  return next;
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
