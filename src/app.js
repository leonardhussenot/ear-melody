import { AudioEngine } from './audio.js';
import { pickMelodyForLevel } from './generator.js';
import { LEVELS, getLevelById } from './levels.js';
import {
  createEmptyProgress,
  getLevelMastery,
  getProgressOverview,
  getWeakestDegreesSummary,
  isLevelMastered,
  loadProgress,
  recordRoundResult,
  saveProgress,
} from './progress.js';
import {
  DEGREE_COLORS,
  DEGREE_LABELS,
  buildUserAttemptNotes,
  computeContour,
  degreeToMidi,
  formatDegree,
  getKeyName,
  getResolutionPath,
  gradeDegreeAttempt,
  noteRelativeSemitone,
  pickComfortableTonic,
} from './theory.js';

const ONBOARDING_KEY = 'ear-melody-onboarding-dismissed-v1';
const SPEEDS = [0.75, 1.0, 1.2];
const SPEED_LABELS = { 0.75: '0.75×', 1: '1.0×', 1.2: '1.2×' };
const DIR_SYMBOLS = { up: '↑', same: '→', down: '↓' };

class TonicApp {
  constructor() {
    this.audio = new AudioEngine();
    this.progress = loadProgress();
    this.recentMelodyIds = [];
    this.onboardingDismissed = this.loadOnboardingDismissed();

    // Active round state
    this.level = getLevelById(this.progress.currentLevelId);
    this.melody = null;
    this.tonicMidi = 60;
    this.droneEnabled = this.level.defaultDrone;
    this.playingIndex = -1;
    this.playingPass = null; // 'actual' | 'yours' | null
    this.toastTimer = null;

    // Answering state
    this.submitted = false;
    this.rootPhase = 'find-root'; // Level 6: 'find-root' | 'transcribe'
    this.noOnesSelected = false; // Level 1 explicit "No 1s in melody"
    this.lockedRootIndices = new Set();
    this.selectedRootIndices = new Set(); // Level 1 (multi) or Level 6 Phase 1 (single)
    this.contourEntries = []; // length notes.length - 1, values: 'up'|'same'|'down'|null
    this.degreeEntries = []; // length notes.length, values: 1..7 | null
    this.cursor = 0; // active slot index (0..n-1 for transcribe, 0..n-2 for contour)
    this.lastResult = null;
    this.newlyMasteredLevelId = null;

    // Study & progress modal state
    this.modalOpen = false;
    this.modalMode = 'major';
    this.modalTonicMidi = 60;
    this.modalDroneOn = false;
    this.progressModalOpen = false;
    this.progressMode = 'major';
    this.resetArmed = false;
    this.resetArmTimer = null;
    this.lastFocusedBeforeModal = null;

    this.cacheDom();
    this.applyTheme();
    this.bindEvents();
    this.renderOnboardingCue();
    this.renderLevelRail();
    this.syncTopControls();
    this.loadNewMelody({ autoplay: false });
  }

  loadOnboardingDismissed() {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(ONBOARDING_KEY) === '1';
    } catch {
      return false;
    }
  }

  dismissOnboarding() {
    this.onboardingDismissed = true;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ONBOARDING_KEY, '1');
      }
    } catch {
      // Ignore storage errors
    }
    this.renderOnboardingCue();
  }

  renderOnboardingCue() {
    if (!this.el.onboardingCue) return;
    this.el.onboardingCue.classList.toggle('hidden', this.onboardingDismissed);
  }

  cacheDom() {
    this.el = {
      levelRail: document.getElementById('level-rail'),
      sourceBtns: Array.from(document.querySelectorAll('[data-source]')),
      streakPill: document.getElementById('streak-pill'),
      streakCount: document.getElementById('streak-count'),
      progressBtn: document.getElementById('progress-btn'),
      colorsBtn: document.getElementById('colors-btn'),
      themeBtn: document.getElementById('theme-btn'),
      themeIcon: document.getElementById('theme-icon'),

      onboardingCue: document.getElementById('onboarding-cue'),
      onboardingDismissBtn: document.getElementById('onboarding-dismiss-btn'),

      levelBadge: document.getElementById('level-badge'),
      modeBadge: document.getElementById('mode-badge'),
      keyBadge: document.getElementById('key-badge'),
      keyLockBtn: document.getElementById('key-lock-btn'),
      stageTitle: document.getElementById('stage-title'),
      stageSubtitle: document.getElementById('stage-subtitle'),
      titleVisBtn: document.getElementById('title-visibility-btn'),
      melodyTag: document.getElementById('melody-tag'),

      levelProgressStrip: document.getElementById('level-progress-strip'),
      milestoneDots: document.getElementById('milestone-dots'),
      levelProgressText: document.getElementById('level-progress-text'),
      levelProgressFill: document.getElementById('level-progress-fill'),

      phaseBar: document.getElementById('phase-bar'),
      phaseStep1: document.getElementById('phase-step-1'),
      phaseStep2: document.getElementById('phase-step-2'),

      playBtn: document.getElementById('play-btn'),
      playIcon: document.getElementById('play-icon'),
      playLabel: document.getElementById('play-label'),
      loopBtn: document.getElementById('loop-btn'),
      droneBtn: document.getElementById('drone-btn'),
      droneLabel: document.getElementById('drone-label'),
      tonicBtn: document.getElementById('tonic-btn'),
      speedBtn: document.getElementById('speed-btn'),
      speedLabel: document.getElementById('speed-label'),

      contourFrame: document.getElementById('contour-frame'),
      contourSvg: document.getElementById('contour-svg'),
      contourCaption: document.getElementById('contour-caption'),
      postCheckHint: document.getElementById('post-check-hint'),
      slotsContainer: document.getElementById('slots-container'),
      resolutionStrip: document.getElementById('resolution-strip'),

      inputZone: document.getElementById('input-zone'),
      tapPrompt: document.getElementById('tap-prompt'),
      tapPromptText: document.getElementById('tap-prompt-text'),
      rootTryFeedback: document.getElementById('root-try-feedback'),
      contourPad: document.getElementById('contour-pad'),
      contourKeys: Array.from(document.querySelectorAll('.contour-key')),
      octaveCue: document.getElementById('octave-cue'),
      degreePad: document.getElementById('degree-pad'),

      noOnesBtn: document.getElementById('no-ones-btn'),
      undoBtn: document.getElementById('undo-btn'),
      clearBtn: document.getElementById('clear-btn'),
      skipBtn: document.getElementById('skip-btn'),
      stepStatus: document.getElementById('step-status'),
      checkBtn: document.getElementById('check-btn'),
      checkLabel: document.getElementById('check-label'),

      feedbackPanel: document.getElementById('feedback-panel'),
      feedbackBadge: document.getElementById('feedback-badge'),
      feedbackDetail: document.getElementById('feedback-detail'),
      hearYoursBtn: document.getElementById('hear-yours-btn'),
      hearActualBtn: document.getElementById('hear-actual-btn'),
      resolveMissedBtn: document.getElementById('resolve-missed-btn'),
      nextBtn: document.getElementById('next-btn'),
      feedbackInsight: document.getElementById('feedback-insight'),
      levelUpBanner: document.getElementById('level-up-banner'),
      levelUpText: document.getElementById('level-up-text'),
      levelUpBtn: document.getElementById('level-up-btn'),

      pedagogyTip: document.getElementById('pedagogy-tip'),
      shortcutHint: document.getElementById('shortcut-hint'),

      // Degree Guide Modal
      colorsModal: document.getElementById('colors-modal'),
      colorsCloseBtn: document.getElementById('colors-close-btn'),
      refModeBtns: Array.from(document.querySelectorAll('[data-ref-mode]')),
      modalKeyPill: document.getElementById('modal-key-pill'),
      modalDroneBtn: document.getElementById('modal-drone-btn'),
      modalFocusBanner: document.getElementById('modal-focus-banner'),
      colorList: document.getElementById('color-list'),

      // Progress Monitor Modal
      progressModal: document.getElementById('progress-modal'),
      progressCloseBtn: document.getElementById('progress-close-btn'),
      progressModeBtns: Array.from(document.querySelectorAll('[data-progress-mode]')),
      kpiMelodiesVal: document.getElementById('kpi-melodies-val'),
      kpiMelodiesSub: document.getElementById('kpi-melodies-sub'),
      kpiAccuracyVal: document.getElementById('kpi-accuracy-val'),
      kpiAccuracySub: document.getElementById('kpi-accuracy-sub'),
      kpiStreakVal: document.getElementById('kpi-streak-val'),
      kpiStreakSub: document.getElementById('kpi-streak-sub'),
      kpiMasteredVal: document.getElementById('kpi-mastered-val'),
      kpiMasteredSub: document.getElementById('kpi-mastered-sub'),
      progressTrendMeta: document.getElementById('progress-trend-meta'),
      progressSparkline: document.getElementById('progress-sparkline'),
      progressDegreeGrid: document.getElementById('progress-degree-grid'),
      progressLevelList: document.getElementById('progress-level-list'),
      progressResetBtn: document.getElementById('progress-reset-btn'),
    };
  }

  bindEvents() {
    this.el.onboardingDismissBtn?.addEventListener('click', () => this.dismissOnboarding());

    // Source selector
    this.el.sourceBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progress.settings.source = btn.dataset.source;
        saveProgress(this.progress);
        this.syncTopControls();
        this.loadNewMelody({ autoplay: false });
      });
    });

    // Theme toggle
    this.el.themeBtn.addEventListener('click', () => {
      this.progress.settings.theme = this.progress.settings.theme === 'dark' ? 'light' : 'dark';
      saveProgress(this.progress);
      this.applyTheme();
    });

    // Familiar title visibility ("Title: Hidden" vs "Title: Shown")
    this.el.titleVisBtn.addEventListener('click', () => {
      this.progress.settings.showFamiliarTitle = !this.progress.settings.showFamiliarTitle;
      saveProgress(this.progress);
      this.renderMelodyTag();
    });

    // Transport controls
    this.el.playBtn.addEventListener('click', () => this.togglePlay());
    this.el.loopBtn.addEventListener('click', () => this.toggleLoop());
    this.el.droneBtn.addEventListener('click', () => this.toggleDrone());
    this.el.tonicBtn.addEventListener('click', () => {
      this.audio.playTonicAnchor(this.tonicMidi, this.melody.mode);
    });
    this.el.speedBtn.addEventListener('click', () => this.cycleSpeed());

    // Contour SVG post-check click & keyboard activation
    this.el.contourSvg.addEventListener('click', (e) => {
      if (!this.submitted) return;
      const dot = e.target.closest('[data-note-idx]');
      if (dot) {
        this.handleSlotClick(Number(dot.dataset.noteIdx));
      }
    });
    this.el.contourSvg.addEventListener('keydown', (e) => {
      if (!this.submitted) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const dot = e.target.closest('[data-note-idx]');
      if (dot) {
        e.preventDefault();
        this.handleSlotClick(Number(dot.dataset.noteIdx));
      }
    });

    // Contour pad
    this.el.contourKeys.forEach((btn) => {
      btn.addEventListener('click', () => this.enterContour(btn.dataset.dir));
    });

    // Action row
    this.el.noOnesBtn.addEventListener('click', () => this.toggleNoOnes());
    this.el.undoBtn.addEventListener('click', () => this.handleUndo());
    this.el.clearBtn.addEventListener('click', () => this.handleClear());
    this.el.skipBtn.addEventListener('click', () => this.loadNewMelody({ autoplay: false }));
    this.el.checkBtn.addEventListener('click', () => this.handlePrimarySubmit());

    // Feedback panel
    this.el.hearYoursBtn.addEventListener('click', () => this.togglePlayYours());
    this.el.hearActualBtn.addEventListener('click', () => this.togglePlay());
    this.el.nextBtn.addEventListener('click', () => this.loadNewMelody({ autoplay: true }));
    this.el.resolveMissedBtn.addEventListener('click', () => this.resolveNextMissed());
    this.el.levelUpBtn.addEventListener('click', () => {
      const nextId = Math.min(LEVELS.length, this.level.id + 1);
      this.selectLevel(nextId);
    });

    // Key lock toggle
    this.el.keyLockBtn.addEventListener('click', () => {
      this.progress.settings.newKeyEachRound = !this.progress.settings.newKeyEachRound;
      saveProgress(this.progress);
      this.syncTopControls();
      this.renderHeader();
    });

    // Degree Guide modal
    this.el.colorsBtn.addEventListener('click', () => this.openColorsModal());
    this.el.colorsCloseBtn.addEventListener('click', () => this.closeColorsModal());
    this.el.colorsModal.addEventListener('click', (e) => {
      if (e.target === this.el.colorsModal) this.closeColorsModal();
    });
    this.el.refModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.modalMode = btn.dataset.refMode;
        this.renderColorsModal();
      });
    });
    this.el.modalDroneBtn.addEventListener('click', () => {
      this.modalDroneOn = !this.modalDroneOn;
      if (this.modalDroneOn) {
        this.audio.startDrone(this.modalTonicMidi, 0.22);
      } else {
        this.audio.stopDrone();
      }
      this.renderColorsModal();
    });

    // Progress Monitor modal
    this.el.progressBtn.addEventListener('click', () => this.openProgressModal());
    this.el.streakPill.addEventListener('click', () => this.openProgressModal());
    this.el.progressCloseBtn.addEventListener('click', () => this.closeProgressModal());
    this.el.progressModal.addEventListener('click', (e) => {
      if (e.target === this.el.progressModal) this.closeProgressModal();
    });
    this.el.progressModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progressMode = btn.dataset.progressMode;
        this.renderProgressModal();
      });
    });
    this.el.progressResetBtn.addEventListener('click', () => this.handleTwoStepReset());

    // Global keyboard shortcuts
    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  applyTheme() {
    const theme = this.progress.settings.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    this.el.themeIcon.textContent = theme === 'dark' ? '☀' : '◐';
  }

  syncTopControls() {
    const { source, speed, loop, newKeyEachRound } = this.progress.settings;
    this.el.sourceBtns.forEach((btn) => {
      const isActive = btn.dataset.source === source;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    this.el.streakCount.textContent = String(this.progress.streak);
    this.el.streakPill.classList.toggle('hot', this.progress.streak >= 3);
    this.el.streakPill.setAttribute(
      'aria-label',
      `Clean consecutive rounds: ${this.progress.streak}. Open Progress Monitor`
    );
    this.el.speedLabel.textContent = SPEED_LABELS[speed] || `${speed}×`;
    this.el.loopBtn.classList.toggle('active', loop);
    this.el.loopBtn.setAttribute('aria-pressed', String(loop));
    this.audio.setLoop(loop);

    const locked = !newKeyEachRound;
    this.el.keyLockBtn.textContent = locked ? '🔒 Key locked' : '↻ New key each round';
    this.el.keyLockBtn.classList.toggle('active', locked);
    this.el.keyLockBtn.setAttribute('aria-pressed', String(locked));
  }

  renderLevelRail() {
    this.el.levelRail.innerHTML = '';
    for (const lvl of LEVELS) {
      const mastery = getLevelMastery(this.progress, lvl.id);
      const mastered = isLevelMastered(this.progress, lvl.id);
      const isActive = lvl.id === this.level.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `level-pill${isActive ? ' active' : ''}${mastered ? ' mastered' : ''}`;
      btn.dataset.levelId = String(lvl.id);
      if (isActive) {
        btn.setAttribute('aria-current', 'step');
      }
      const roleHint = lvl.taskType === 'root-then-transcribe'
        ? '1. Find Root → 2. Transcribe'
        : lvl.title;
      btn.title = `${roleHint} — ${mastery}% mastery`;
      btn.setAttribute(
        'aria-label',
        `Level ${lvl.id}: ${lvl.shortName}, ${mastery}% mastery${mastered ? ', mastered' : ''}`
      );
      btn.innerHTML = `
        <span class="level-pill-top">
          <span>L${lvl.id}</span>
          ${mastered ? '<span class="level-pill-check" aria-hidden="true">✓</span>' : `<span>${mastery > 0 ? `${mastery}%` : ''}</span>`}
        </span>
        <span class="level-pill-name">${lvl.shortName}</span>
        <span class="level-pill-bar"><span class="level-pill-fill" style="width:${mastery}%"></span></span>
      `;
      btn.addEventListener('click', () => this.selectLevel(lvl.id));
      this.el.levelRail.appendChild(btn);
    }
  }

  selectLevel(levelId) {
    this.audio.stopMelody();
    this.level = getLevelById(levelId);
    this.progress.currentLevelId = levelId;
    saveProgress(this.progress);

    this.droneEnabled = this.level.defaultDrone;
    if (!this.droneEnabled) {
      this.audio.stopDrone();
    }

    this.renderLevelRail();
    this.loadNewMelody({ autoplay: false });
  }

  loadNewMelody({ autoplay = false } = {}) {
    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.submitted = false;
    this.lastResult = null;
    this.newlyMasteredLevelId = null;
    this.hideResolutionStrip();

    const melody = pickMelodyForLevel(
      this.level.id,
      this.progress.settings.source,
      this.recentMelodyIds,
      { progress: this.progress }
    );
    this.melody = melody;
    this.recentMelodyIds = [...this.recentMelodyIds, melody.id].slice(-5);

    if (this.progress.settings.newKeyEachRound || !this.tonicMidi) {
      this.tonicMidi = pickComfortableTonic(melody.notes, melody.mode, this.tonicMidi);
    }

    // Reset task inputs
    const n = melody.notes.length;
    this.rootPhase = this.level.taskType === 'root-then-transcribe' ? 'find-root' : 'transcribe';
    this.noOnesSelected = false;
    this.selectedRootIndices = new Set();
    this.lockedRootIndices = new Set();
    this.contourEntries = Array(Math.max(0, n - 1)).fill(null);
    this.degreeEntries = Array(n).fill(null);
    this.cursor = 0;

    // Drone behavior: if drone is already actively running in audio engine, smoothly retune it
    if (this.droneEnabled && this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    } else if (!this.droneEnabled) {
      this.audio.stopDrone();
    }

    this.el.rootTryFeedback.classList.add('hidden');
    this.el.postCheckHint.classList.add('hidden');
    this.el.feedbackPanel.classList.add('hidden');
    this.el.inputZone.classList.remove('hidden');

    this.renderHeader();
    this.renderLevelProgressStrip();
    this.renderPhaseBar();
    this.renderTransport();
    this.renderDegreePad();
    this.renderInputVisibility();
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
    this.syncTopControls();

    if (autoplay) {
      if (this.droneEnabled) {
        this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
      }
      setTimeout(() => this.playCurrentMelody(), 180);
    }
  }

  renderHeader() {
    this.el.levelBadge.textContent = `Level ${this.level.id}`;
    this.el.modeBadge.textContent = this.melody.mode === 'minor' ? 'Natural Minor' : 'Major';

    if (this.submitted) {
      this.el.keyBadge.textContent = getKeyName(this.tonicMidi, this.melody.mode);
    } else {
      this.el.keyBadge.textContent = this.progress.settings.newKeyEachRound
        ? 'Random key'
        : getKeyName(this.tonicMidi, this.melody.mode);
    }

    this.el.stageTitle.textContent = this.level.shortName === 'Find Home'
      ? 'Find Home (1)'
      : this.level.title.replace(/^Level \d+ · /, '');

    if (this.level.taskType === 'root-then-transcribe' && !this.submitted) {
      this.el.stageSubtitle.textContent = this.rootPhase === 'find-root'
        ? 'No drone. Listen to the melody and tap one note that feels like 1 (Home).'
        : 'Root locked! Now transcribe the remaining scale degrees of the melody.';
    } else {
      this.el.stageSubtitle.textContent = this.level.subtitle;
    }

    this.el.pedagogyTip.textContent = this.level.tip;
    this.renderMelodyTag();
  }

  renderMelodyTag() {
    const isFamiliar = Boolean(this.melody?.isFamiliar);
    this.el.titleVisBtn.classList.toggle('hidden', !isFamiliar);

    if (!isFamiliar) {
      this.el.melodyTag.classList.remove('hidden');
      this.el.melodyTag.innerHTML = 'Fresh musical phrase';
      return;
    }

    const showTitle = this.progress.settings.showFamiliarTitle;
    this.el.titleVisBtn.textContent = showTitle ? 'Title: Shown' : 'Title: Hidden';
    this.el.titleVisBtn.setAttribute('aria-pressed', String(showTitle));
    this.el.titleVisBtn.classList.toggle('active', showTitle);

    if (this.submitted || showTitle) {
      this.el.melodyTag.classList.remove('hidden');
      this.el.melodyTag.innerHTML = `<span class="melody-title-chip">♪ ${this.melody.title}</span>`;
    } else {
      this.el.melodyTag.innerHTML = '';
      this.el.melodyTag.classList.add('hidden');
    }
  }

  renderPhaseBar() {
    const isTwoPhase = this.level.taskType === 'root-then-transcribe';
    this.el.phaseBar.classList.toggle('hidden', !isTwoPhase);
    if (!isTwoPhase) return;

    const inRoot = this.rootPhase === 'find-root' && !this.submitted;
    const inTranscribe = this.rootPhase === 'transcribe' && !this.submitted;

    this.el.phaseStep1.className = `phase-step ${inRoot ? 'active' : 'done'}`;
    this.el.phaseStep2.className = `phase-step ${inTranscribe ? 'active' : this.submitted ? 'done' : ''}`;
  }

  renderTransport() {
    const playingActual = this.audio.isPlaying && this.playingPass !== 'yours';
    const playingYours = this.audio.isPlaying && this.playingPass === 'yours';

    this.el.playBtn.classList.toggle('playing', playingActual);
    this.el.playIcon.textContent = playingActual ? '■' : '▶';
    this.el.playLabel.textContent = playingActual ? 'Stop' : 'Play Melody';

    this.el.droneBtn.classList.toggle('active', this.droneEnabled);
    this.el.droneBtn.setAttribute('aria-pressed', String(this.droneEnabled));
    this.el.droneLabel.textContent = !this.level.defaultDrone && !this.droneEnabled
      ? 'Drone Hint'
      : 'Drone';

    const hideTonicHint = this.level.taskType === 'root-then-transcribe' && this.rootPhase === 'find-root' && !this.submitted;
    this.el.tonicBtn.textContent = hideTonicHint ? 'Hint: Hear 1' : 'Hear 1';
    this.el.tonicBtn.title = hideTonicHint
      ? 'Play Home (1) hint reference (T)'
      : 'Play Home (1) chord reference (T)';

    if (this.el.hearYoursBtn) {
      this.el.hearYoursBtn.textContent = playingYours ? '■ Stop Yours' : '▶ Hear Yours';
      this.el.hearYoursBtn.classList.toggle('active', playingYours);
    }
    if (this.el.hearActualBtn) {
      this.el.hearActualBtn.textContent = playingActual ? '■ Stop' : '▶ Hear Actual';
      this.el.hearActualBtn.classList.toggle('active', playingActual);
    }
  }

  getDegreeUnlockHint(deg, mode) {
    for (const lvl of LEVELS) {
      if (lvl.mode === mode && lvl.allowedDegrees.includes(deg)) {
        return `Unlocks in Level ${lvl.id} (${lvl.shortName})`;
      }
    }
    return 'Locked at this level';
  }

  renderDegreePad() {
    const mode = this.melody.mode;
    const labels = DEGREE_LABELS[mode];
    const colors = DEGREE_COLORS[mode];
    this.el.degreePad.innerHTML = '';

    for (let deg = 1; deg <= 7; deg++) {
      const allowed = this.level.allowedDegrees.includes(deg);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `pad-key${deg === 1 ? ' is-tonic' : ''}`;
      btn.disabled = !allowed;
      btn.dataset.degree = String(deg);
      btn.title = allowed
        ? `${labels[deg]} (${colors[deg].name}) — ${colors[deg].hint}`
        : this.getDegreeUnlockHint(deg, mode);
      btn.setAttribute('aria-label', `Degree ${labels[deg]}: ${colors[deg].name}`);
      btn.innerHTML = `
        <span class="pad-symbol">${labels[deg]}</span>
        <span class="pad-sub">${colors[deg].name}</span>
      `;
      btn.addEventListener('click', () => this.enterDegree(deg));
      this.el.degreePad.appendChild(btn);
    }
  }

  renderInputVisibility() {
    const task = this.level.taskType;
    const isRootSelection = task === 'find-root' || (task === 'root-then-transcribe' && this.rootPhase === 'find-root');
    const isContour = task === 'contour';
    const isTranscribe = task === 'transcribe' || (task === 'root-then-transcribe' && this.rootPhase === 'transcribe');

    this.el.tapPrompt.classList.toggle('hidden', !isRootSelection);
    this.el.contourPad.classList.toggle('hidden', !isContour);
    this.el.octaveCue.classList.toggle('hidden', !isTranscribe);
    this.el.degreePad.classList.toggle('hidden', !isTranscribe);
    this.el.noOnesBtn.classList.toggle('hidden', task !== 'find-root');

    if (task === 'find-root') {
      this.el.tapPromptText.innerHTML = 'Tap every note on <strong>1 (Home)</strong> — there may be one, several, or none.';
      this.el.checkLabel.textContent = 'Check';
    } else if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      this.el.tapPromptText.innerHTML = 'Tap the note slot where <strong>1 (Home)</strong> lands, then confirm.';
      this.el.checkLabel.textContent = 'Lock Root';
    } else {
      this.el.checkLabel.textContent = 'Check';
    }

    this.renderShortcutHint();
  }

  renderShortcutHint() {
    if (!this.el.shortcutHint) return;
    const task = this.level.taskType;
    if (task === 'find-root') {
      this.el.shortcutHint.textContent = 'Space: Play · 1–9: Toggle 1s · N: No 1s · D: Drone · L: Loop · Enter: Check';
    } else if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      this.el.shortcutHint.textContent = 'Space: Play · 1–9: Pick Root · D: Drone · L: Loop · Enter: Lock Root';
    } else if (task === 'contour') {
      this.el.shortcutHint.textContent = 'Space: Play · ↑ → ↓: Contour · Backspace: Undo · D: Drone · L: Loop · Enter: Check';
    } else {
      this.el.shortcutHint.textContent = 'Space: Play · 1–7: Degrees · ← →: Move · D: Drone · L: Loop · Enter: Check';
    }
  }

  renderSlots() {
    const notes = this.melody.notes;
    const mode = this.melody.mode;
    const task = this.level.taskType;
    const maxBeats = Math.max(...notes.map((x) => x.beats || 1));

    this.el.slotsContainer.innerHTML = '';

    notes.forEach((note, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'note-slot';
      btn.dataset.index = String(idx);

      if (idx === this.playingIndex) btn.classList.add('playing');

      let indexLabel = String(idx + 1);
      let valueHtml = '<span class="slot-value empty">·</span>';
      let subHtml = '';
      let ariaLabel = `Note ${idx + 1}`;

      if (this.submitted) {
        btn.classList.add('revealed');
        const actualLabel = formatDegree(note.degree, mode, note.octave, true);

        if (task === 'find-root') {
          const isTonic = note.degree === 1;
          const userPicked = this.selectedRootIndices.has(idx);
          if (isTonic && userPicked) {
            btn.classList.add('correct');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'home ✓';
            ariaLabel = `Note ${idx + 1}: actual ${actualLabel}, marked correctly`;
          } else if (isTonic && !userPicked) {
            btn.classList.add('wrong');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'missed 1';
            ariaLabel = `Note ${idx + 1}: actual ${actualLabel}, missed tonic — tap to resolve`;
          } else if (!isTonic && userPicked) {
            btn.classList.add('wrong');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'not 1';
            ariaLabel = `Note ${idx + 1}: actual ${actualLabel}, not tonic — tap to resolve`;
          } else {
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = '';
            ariaLabel = `Note ${idx + 1}: actual ${actualLabel}`;
          }
        } else if (task === 'contour') {
          const actualContour = computeContour(notes, mode);
          if (idx === 0) {
            btn.classList.add('anchor');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'start';
            ariaLabel = `Note 1: starting pitch ${actualLabel}, tap to hear`;
          } else {
            indexLabel = `${idx}→${idx + 1}`;
            const expectedDir = actualContour[idx - 1];
            const guessedDir = this.contourEntries[idx - 1];
            const ok = guessedDir === expectedDir;
            btn.classList.add(ok ? 'correct' : 'wrong');
            valueHtml = `<span class="slot-value">${DIR_SYMBOLS[expectedDir]}</span>`;
            subHtml = ok
              ? actualLabel
              : `<span class="struck">${DIR_SYMBOLS[guessedDir] || '?'}</span><span class="actual-deg">${actualLabel}</span>`;
            ariaLabel = `Step ${idx} to ${idx + 1}: actual ${expectedDir} (${actualLabel}), ${ok ? 'correct' : `entered ${guessedDir || 'empty'}, tap to resolve`}`;
          }
        } else {
          const guessed = this.degreeEntries[idx];
          const ok = guessed === note.degree;
          btn.classList.add(ok ? 'correct' : 'wrong');
          valueHtml = `<span class="slot-value">${actualLabel}</span>`;
          if (!ok) {
            const guessedLabel = guessed ? formatDegree(guessed, mode) : '?';
            subHtml = `<span class="struck">${guessedLabel}</span> → <span class="actual-deg">${actualLabel}</span>`;
            ariaLabel = `Note ${idx + 1}: entered ${guessedLabel}, actual ${actualLabel} — tap to resolve to 1`;
          } else {
            subHtml = '✓';
            ariaLabel = `Note ${idx + 1}: ${actualLabel}, correct — tap to hear`;
          }
        }
        btn.title = `Click to hear note #${idx + 1} (${actualLabel}) — resolves to 1 if missed`;
      } else {
        // Active answering state
        if (task === 'find-root') {
          const picked = this.selectedRootIndices.has(idx);
          btn.setAttribute('aria-pressed', String(picked));
          if (picked) {
            btn.classList.add('selected-root');
            valueHtml = '<span class="slot-value">1</span>';
            subHtml = 'home';
            ariaLabel = `Note ${idx + 1}: marked as 1 (Home)`;
          } else {
            ariaLabel = `Note ${idx + 1}: unmarked, tap if this note lands on 1`;
          }
        } else if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
          const picked = this.selectedRootIndices.has(idx);
          btn.setAttribute('aria-pressed', String(picked));
          if (picked) {
            btn.classList.add('selected-root');
            valueHtml = '<span class="slot-value">1?</span>';
            subHtml = 'root';
            ariaLabel = `Note ${idx + 1}: selected candidate for Root (1)`;
          } else {
            ariaLabel = `Note ${idx + 1}: tap to select as Root (1)`;
          }
        } else if (task === 'contour') {
          if (idx === 0) {
            btn.classList.add('anchor');
            valueHtml = '<span class="slot-value">●</span>';
            subHtml = 'start';
            btn.title = 'Click to hear Note 1 (starting pitch)';
            ariaLabel = 'Note 1: starting pitch anchor, click to hear';
          } else {
            indexLabel = `${idx}→${idx + 1}`;
            const stepIdx = idx - 1;
            const dir = this.contourEntries[stepIdx];
            if (stepIdx === this.cursor) {
              btn.classList.add('cursor');
              btn.setAttribute('aria-current', 'step');
            }
            if (dir) {
              valueHtml = `<span class="slot-value">${DIR_SYMBOLS[dir]}</span>`;
              subHtml = dir;
              ariaLabel = `Step ${idx} to ${idx + 1}: ${dir}`;
            } else {
              ariaLabel = `Step ${idx} to ${idx + 1}: empty`;
            }
          }
        } else {
          // Transcribe (Levels 3-5, Level 6 Phase 2, Levels 7-8)
          const isLocked = this.lockedRootIndices.has(idx);
          const entered = this.degreeEntries[idx];
          if (isLocked) {
            btn.classList.add('locked-root');
            btn.title = 'Locked Root (1) — click to hear this pitch';
          }
          if (idx === this.cursor) {
            btn.classList.add('cursor');
            btn.setAttribute('aria-current', 'step');
          }
          if (entered) {
            const enteredLabel = formatDegree(entered, mode);
            valueHtml = `<span class="slot-value">${enteredLabel}</span>`;
            subHtml = isLocked ? 'root ✓' : '';
            ariaLabel = isLocked
              ? `Note ${idx + 1}: locked Root 1, click to hear pitch`
              : `Note ${idx + 1}: entered ${enteredLabel}`;
          } else {
            ariaLabel = `Note ${idx + 1}: empty`;
          }
        }
      }

      btn.setAttribute('aria-label', ariaLabel);
      const beatWidthPct = Math.round(28 + ((note.beats || 1) / maxBeats) * 52);

      btn.innerHTML = `
        <span class="slot-index">${indexLabel}</span>
        ${valueHtml}
        <span class="slot-sub">${subHtml}</span>
        <span class="slot-beat-bar" style="width:${beatWidthPct}%"></span>
      `;

      btn.addEventListener('click', () => this.handleSlotClick(idx));
      this.el.slotsContainer.appendChild(btn);
    });
  }

  /**
   * Draw sleek SVG visualization:
   * - Level 2 (Contour) pre-submit: draws live user contour path.
   * - Other levels pre-submit: draws clean rhythmic pulse timeline (no pitch spoiler).
   * - Post-submit (all levels): reveals true melodic pitch curve with interactive tonic 1 line & dots!
   */
  renderContourSvg() {
    const svg = this.el.contourSvg;
    const notes = this.melody.notes;
    const mode = this.melody.mode;
    const count = notes.length;
    const W = 640;
    const H = 96;
    const padX = 34;
    const padYTop = 28;
    const padYBottom = 14;

    const xFor = (i) => (count === 1 ? W / 2 : padX + (i / (count - 1)) * (W - padX * 2));

    // Reveal true pitch contour after check
    if (this.submitted) {
      this.el.contourCaption.textContent = 'True melodic contour · dashed line = 1 (Home)';
      const semis = notes.map((nt) => noteRelativeSemitone(nt, mode));
      const minS = Math.min(...semis, 0);
      const maxS = Math.max(...semis, 0);
      const span = Math.max(5, maxS - minS);

      const yForSemi = (s) => H - padYBottom - ((s - minS) / span) * (H - padYTop - padYBottom);
      const tonicY = yForSemi(0);

      const points = notes.map((nt, i) => ({
        x: xFor(i),
        y: yForSemi(semis[i]),
        degree: nt.degree,
        label: formatDegree(nt.degree, mode, nt.octave, true),
        ok: this.isSlotCorrect(i),
      }));

      const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

      let markup = `
        <line x1="${padX - 10}" y1="${tonicY.toFixed(1)}" x2="${W - padX + 10}" y2="${tonicY.toFixed(1)}"
              stroke="var(--accent)" stroke-opacity="0.38" stroke-dasharray="4 4" stroke-width="1.2" />
        <path d="${pathD}" fill="none" stroke="var(--text-muted)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity="0.55" />
      `;

      points.forEach((p, i) => {
        const isPlaying = i === this.playingIndex;
        const fill = isPlaying
          ? 'var(--accent)'
          : p.ok
            ? 'var(--sage)'
            : 'var(--terra)';
        const r = isPlaying ? 7.5 : p.degree === 1 ? 6.5 : 5.5;
        const actionHint = p.ok ? 'tap to hear' : 'tap to resolve to 1';
        markup += `
          <circle class="contour-dot" data-note-idx="${i}" tabindex="0" role="button"
                  aria-label="Note ${i + 1}: ${p.label}, ${actionHint}"
                  cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--bg)" stroke-width="2">
            <title>Note #${i + 1}: ${p.label} (${actionHint})</title>
          </circle>
        `;
      });

      svg.innerHTML = markup;
      return;
    }

    // Level 2 (Contour) live drawing while answering
    if (this.level.taskType === 'contour') {
      this.el.contourCaption.textContent = 'Your sketched contour (N notes, N−1 steps)';
      const levels = [0];
      for (let i = 0; i < this.contourEntries.length; i++) {
        const dir = this.contourEntries[i];
        if (!dir) break;
        const prev = levels[levels.length - 1];
        levels.push(dir === 'up' ? prev + 1 : dir === 'down' ? prev - 1 : prev);
      }

      const minL = Math.min(...levels, -2);
      const maxL = Math.max(...levels, 2);
      const span = Math.max(4, maxL - minL);
      const yForL = (l) => H - padYBottom - ((l - minL) / span) * (H - padYTop - padYBottom);

      let markup = `
        <line x1="${padX - 10}" y1="${(H / 2).toFixed(1)}" x2="${W - padX + 10}" y2="${(H / 2).toFixed(1)}"
              stroke="var(--border-strong)" stroke-dasharray="3 5" stroke-width="1" opacity="0.6" />
      `;

      const pts = levels.map((l, i) => ({ x: xFor(i), y: yForL(l) }));
      if (pts.length > 1) {
        const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        markup += `<path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />`;
      }

      for (let i = 0; i < count; i++) {
        const isEntered = i < pts.length;
        const x = xFor(i);
        const y = isEntered ? pts[i].y : H / 2;
        const isPlaying = i === this.playingIndex;
        const fill = isPlaying
          ? 'var(--accent)'
          : isEntered
            ? 'var(--text)'
            : 'var(--border-strong)';
        markup += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isPlaying ? 6.5 : isEntered ? 4.8 : 3.5}" fill="${fill}" />`;
      }

      svg.innerHTML = markup;
      return;
    }

    // All other levels while answering: clean rhythmic phrasing bar view (zero pitch spoilers!)
    this.el.contourCaption.textContent = `${count} notes · rhythm & phrasing`;
    const totalBeats = notes.reduce((sum, nt) => sum + (nt.beats || 1), 0);
    let beatCursor = 0;
    const innerW = W - padX * 2;
    const midY = H / 2;

    let markup = `
      <line x1="${padX}" y1="${midY}" x2="${W - padX}" y2="${midY}" stroke="var(--border)" stroke-width="1" />
    `;

    notes.forEach((nt, i) => {
      const b = nt.beats || 1;
      const x = padX + (beatCursor / totalBeats) * innerW;
      const w = Math.max(14, (b / totalBeats) * innerW - 8);
      const isPlaying = i === this.playingIndex;
      const isFilled = this.level.taskType === 'find-root'
        ? this.selectedRootIndices.has(i)
        : this.level.taskType === 'root-then-transcribe' && this.rootPhase === 'find-root'
          ? this.selectedRootIndices.has(i)
          : this.degreeEntries[i] !== null;

      const isCursor = !this.submitted
        && (this.level.taskType === 'transcribe'
          || (this.level.taskType === 'root-then-transcribe' && this.rootPhase === 'transcribe'))
        && i === this.cursor;

      const barH = isPlaying ? 28 : isFilled ? 16 : isCursor ? 14 : 10;
      const fill = isPlaying
        ? 'var(--accent)'
        : isFilled
          ? 'var(--text)'
          : isCursor
            ? 'var(--accent)'
            : 'var(--border-strong)';

      markup += `
        <rect x="${x.toFixed(1)}" y="${(midY - barH / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${barH}" rx="5"
              fill="${fill}" opacity="${isPlaying ? 1 : isFilled ? 0.72 : isCursor ? 0.5 : 0.4}" />
      `;
      beatCursor += b;
    });

    svg.innerHTML = markup;
  }

  isSlotCorrect(idx) {
    const task = this.level.taskType;
    const notes = this.melody.notes;
    if (task === 'find-root') {
      const isTonic = notes[idx].degree === 1;
      return isTonic === this.selectedRootIndices.has(idx);
    }
    if (task === 'contour') {
      if (idx === 0) return true;
      const actual = computeContour(notes, this.melody.mode);
      return this.contourEntries[idx - 1] === actual[idx - 1];
    }
    return this.degreeEntries[idx] === notes[idx].degree;
  }

  // =========================================================================
  // Audio Actions
  // =========================================================================

  togglePlay() {
    if (this.audio.isPlaying && this.playingPass !== 'yours') {
      this.audio.stopMelody();
      this.playingIndex = -1;
      this.playingPass = null;
      this.renderTransport();
      this.renderSlots();
      this.renderContourSvg();
      return;
    }
    this.playCurrentMelody();
  }

  playCurrentMelody() {
    if (this.droneEnabled && !this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    }

    this.playingPass = 'actual';
    this.audio.playMelody({
      notes: this.melody.notes,
      tonicMidi: this.tonicMidi,
      mode: this.melody.mode,
      bpm: this.melody.bpm || 104,
      speedMultiplier: this.progress.settings.speed,
      onNoteStart: (idx) => {
        this.playingIndex = idx;
        this.renderTransport();
        this.renderSlots();
        this.renderContourSvg();
      },
      onPlaybackEnd: () => {
        this.playingIndex = -1;
        this.playingPass = null;
        this.renderTransport();
        this.renderSlots();
        this.renderContourSvg();
      },
    });
    this.renderTransport();
  }

  togglePlayYours() {
    if (!this.submitted) return;
    if (this.audio.isPlaying && this.playingPass === 'yours') {
      this.audio.stopMelody();
      this.playingIndex = -1;
      this.playingPass = null;
      this.renderTransport();
      this.renderSlots();
      this.renderContourSvg();
      return;
    }

    if (this.droneEnabled && !this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    }

    const attemptNotes = buildUserAttemptNotes(
      this.melody.notes,
      this.degreeEntries,
      this.melody.mode
    );
    this.playingPass = 'yours';
    this.audio.playMelody({
      notes: attemptNotes,
      tonicMidi: this.tonicMidi,
      mode: this.melody.mode,
      bpm: this.melody.bpm || 104,
      speedMultiplier: this.progress.settings.speed,
      onNoteStart: (idx) => {
        this.playingIndex = idx;
        this.renderTransport();
        this.renderSlots();
        this.renderContourSvg();
      },
      onPlaybackEnd: () => {
        this.playingIndex = -1;
        this.playingPass = null;
        this.renderTransport();
        this.renderSlots();
        this.renderContourSvg();
      },
    });
    this.renderTransport();
  }

  toggleLoop() {
    this.progress.settings.loop = !this.progress.settings.loop;
    saveProgress(this.progress);
    this.syncTopControls();
  }

  toggleDrone() {
    this.droneEnabled = !this.droneEnabled;
    if (this.droneEnabled) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    } else {
      this.audio.stopDrone();
    }
    this.renderTransport();
  }

  cycleSpeed() {
    const idx = SPEEDS.indexOf(this.progress.settings.speed);
    this.progress.settings.speed = SPEEDS[(idx + 1) % SPEEDS.length];
    saveProgress(this.progress);
    this.syncTopControls();
  }

  // =========================================================================
  // User Input Handling
  // =========================================================================

  toggleNoOnes() {
    if (this.submitted || this.level.taskType !== 'find-root') return;
    this.noOnesSelected = !this.noOnesSelected;
    if (this.noOnesSelected) {
      this.selectedRootIndices.clear();
    }
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  handleSlotClick(idx) {
    if (this.submitted) {
      const note = this.melody.notes[idx];
      if (!this.isSlotCorrect(idx)) {
        this.playNoteResolution(idx);
      } else {
        const midi = degreeToMidi(this.tonicMidi, note.degree, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.7);
      }
      return;
    }

    const task = this.level.taskType;
    if (task === 'find-root') {
      this.noOnesSelected = false;
      if (this.selectedRootIndices.has(idx)) {
        this.selectedRootIndices.delete(idx);
      } else {
        this.selectedRootIndices.add(idx);
      }
      this.renderSlots();
      this.renderContourSvg();
      this.updateActionButtons();
      return;
    }

    if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      this.selectedRootIndices = new Set([idx]);
      this.el.rootTryFeedback.classList.add('hidden');
      this.renderSlots();
      this.renderContourSvg();
      this.updateActionButtons();
      return;
    }

    if (task === 'contour') {
      if (idx === 0) {
        const note = this.melody.notes[0];
        const midi = degreeToMidi(this.tonicMidi, note.degree, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.7, 0.75);
        return;
      }
      this.cursor = idx - 1;
      this.renderSlots();
      return;
    }

    // Transcribe: audition locked root pitch in Level 6 Phase 2, or move cursor
    if (this.lockedRootIndices.has(idx)) {
      const note = this.melody.notes[idx];
      const midi = degreeToMidi(this.tonicMidi, 1, note.octave, this.melody.mode);
      this.audio.playSingleNote(midi, 0.6, 0.72);
      return;
    }

    this.cursor = idx;
    this.renderSlots();
    this.renderContourSvg();
  }

  enterContour(dir) {
    if (this.submitted || this.level.taskType !== 'contour') return;
    if (this.cursor >= this.contourEntries.length) return;

    this.contourEntries[this.cursor] = dir;
    const nextEmpty = this.contourEntries.findIndex((val, i) => i > this.cursor && val === null);
    if (nextEmpty !== -1) {
      this.cursor = nextEmpty;
    } else if (this.cursor < this.contourEntries.length - 1) {
      this.cursor += 1;
    }
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  enterDegree(deg) {
    if (this.submitted) return;
    const isTranscribe = this.level.taskType === 'transcribe'
      || (this.level.taskType === 'root-then-transcribe' && this.rootPhase === 'transcribe');
    if (!isTranscribe) return;
    if (!this.level.allowedDegrees.includes(deg)) return;

    if (this.lockedRootIndices.has(this.cursor)) {
      this.advanceCursorToNextOpen();
    }
    if (this.cursor >= this.degreeEntries.length || this.lockedRootIndices.has(this.cursor)) return;

    this.degreeEntries[this.cursor] = deg;
    this.advanceCursorToNextOpen();
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  advanceCursorToNextOpen() {
    const len = this.degreeEntries.length;
    for (let i = this.cursor + 1; i < len; i++) {
      if (!this.lockedRootIndices.has(i) && this.degreeEntries[i] === null) {
        this.cursor = i;
        return;
      }
    }
    for (let i = 0; i < len; i++) {
      if (!this.lockedRootIndices.has(i) && this.degreeEntries[i] === null) {
        this.cursor = i;
        return;
      }
    }
    if (this.cursor < len - 1 && !this.lockedRootIndices.has(this.cursor + 1)) {
      this.cursor += 1;
    }
  }

  handleUndo() {
    if (this.submitted) return;
    const task = this.level.taskType;

    if (task === 'find-root') {
      if (this.noOnesSelected) {
        this.noOnesSelected = false;
        this.renderSlots();
        this.renderContourSvg();
        this.updateActionButtons();
        return;
      }
      const arr = Array.from(this.selectedRootIndices);
      if (arr.length > 0) {
        this.selectedRootIndices.delete(arr[arr.length - 1]);
        this.renderSlots();
        this.renderContourSvg();
        this.updateActionButtons();
      }
      return;
    }

    if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      const arr = Array.from(this.selectedRootIndices);
      if (arr.length > 0) {
        this.selectedRootIndices.delete(arr[arr.length - 1]);
        this.renderSlots();
        this.renderContourSvg();
        this.updateActionButtons();
      }
      return;
    }

    if (task === 'contour') {
      if (this.contourEntries[this.cursor] !== null) {
        this.contourEntries[this.cursor] = null;
      } else if (this.cursor > 0) {
        this.cursor -= 1;
        this.contourEntries[this.cursor] = null;
      }
      this.renderSlots();
      this.renderContourSvg();
      this.updateActionButtons();
      return;
    }

    // Transcribe
    if (!this.lockedRootIndices.has(this.cursor) && this.degreeEntries[this.cursor] !== null) {
      this.degreeEntries[this.cursor] = null;
    } else {
      for (let i = this.cursor - 1; i >= 0; i--) {
        if (!this.lockedRootIndices.has(i)) {
          this.cursor = i;
          this.degreeEntries[i] = null;
          break;
        }
      }
    }
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  handleClear() {
    if (this.submitted) return;
    const task = this.level.taskType;
    if (task === 'find-root') {
      this.noOnesSelected = false;
      this.selectedRootIndices.clear();
    } else if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      this.selectedRootIndices.clear();
    } else if (task === 'contour') {
      this.contourEntries.fill(null);
      this.cursor = 0;
    } else {
      this.degreeEntries = this.degreeEntries.map((val, idx) => (this.lockedRootIndices.has(idx) ? val : null));
      this.cursor = this.degreeEntries.findIndex((val, idx) => !this.lockedRootIndices.has(idx) && val === null);
      if (this.cursor === -1) this.cursor = 0;
    }
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  updateActionButtons() {
    const task = this.level.taskType;
    let canCheck = false;
    let statusText = '';
    let checkTitle = '';

    if (task === 'find-root') {
      this.el.noOnesBtn.classList.toggle('active', this.noOnesSelected);
      this.el.noOnesBtn.setAttribute('aria-pressed', String(this.noOnesSelected));

      if (this.noOnesSelected) {
        canCheck = true;
        statusText = "Marked 'No 1s' — press Enter to Check";
        checkTitle = 'Check your answer (Enter)';
      } else if (this.selectedRootIndices.size > 0) {
        canCheck = true;
        const count = this.selectedRootIndices.size;
        statusText = `${count} note${count === 1 ? '' : 's'} marked as 1 — ready to Check`;
        checkTitle = 'Check your answer (Enter)';
      } else {
        canCheck = false;
        statusText = "Select 1s above or tap 'No 1s'";
        checkTitle = "Select at least one note on 1 or tap 'No 1s in melody'";
      }
    } else if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      canCheck = this.selectedRootIndices.size === 1;
      statusText = canCheck
        ? 'Ready — press Enter to Lock Root'
        : 'Tap 1 note on Home (1)';
      checkTitle = canCheck
        ? 'Lock Root (Enter)'
        : 'Tap one note slot where 1 (Home) lands';
    } else if (task === 'contour') {
      const total = this.contourEntries.length;
      const filled = this.contourEntries.filter((v) => v !== null).length;
      const remaining = total - filled;
      canCheck = remaining === 0;
      statusText = remaining === 0
        ? 'Ready — press Enter to Check'
        : `Fill ${remaining} more step${remaining === 1 ? '' : 's'} (${filled}/${total})`;
      checkTitle = remaining === 0
        ? 'Check your answer (Enter)'
        : `Fill ${remaining} more contour step${remaining === 1 ? '' : 's'} to enable Check`;
    } else {
      const total = this.degreeEntries.length;
      const filled = this.degreeEntries.filter((v) => v !== null).length;
      const remaining = total - filled;
      canCheck = remaining === 0;
      statusText = remaining === 0
        ? 'Ready — press Enter to Check'
        : `Fill ${remaining} more note${remaining === 1 ? '' : 's'} (${filled}/${total})`;
      checkTitle = remaining === 0
        ? 'Check your answer (Enter)'
        : `Fill ${remaining} more note${remaining === 1 ? '' : 's'} to enable Check`;
    }

    this.el.checkBtn.disabled = !canCheck;
    this.el.checkBtn.title = checkTitle;
    this.el.checkBtn.setAttribute('aria-label', checkTitle);
    if (this.el.stepStatus) {
      this.el.stepStatus.textContent = statusText;
    }
  }

  // =========================================================================
  // Evaluation & Resolution Feedback
  // =========================================================================

  showStatusToast(message, { tone = 'accent', durationMs = 0 } = {}) {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.el.resolutionStrip.textContent = message;
    this.el.resolutionStrip.classList.remove('hidden', 'info');
    if (tone === 'info') {
      this.el.resolutionStrip.classList.add('info');
    }
    if (durationMs > 0) {
      this.toastTimer = setTimeout(() => {
        this.hideResolutionStrip();
      }, durationMs);
    }
  }

  handlePrimarySubmit() {
    if (this.submitted) {
      this.loadNewMelody({ autoplay: true });
      return;
    }

    const task = this.level.taskType;

    // Level 6 Phase 1: Confirm Root before entering Phase 2
    if (task === 'root-then-transcribe' && this.rootPhase === 'find-root') {
      const picked = Array.from(this.selectedRootIndices)[0];
      if (picked === undefined) return;

      const note = this.melody.notes[picked];
      if (note.degree === 1) {
        this.lockedRootIndices.add(picked);
        this.degreeEntries[picked] = 1;
        this.rootPhase = 'transcribe';
        this.cursor = this.degreeEntries.findIndex((val, i) => !this.lockedRootIndices.has(i));
        if (this.cursor === -1) this.cursor = 0;

        const midi = degreeToMidi(this.tonicMidi, 1, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.55, 0.7);

        this.el.rootTryFeedback.classList.add('hidden');
        this.renderHeader();
        this.renderPhaseBar();
        this.renderTransport();
        this.renderInputVisibility();
        this.renderSlots();
        this.renderContourSvg();
        this.updateActionButtons();
        this.showStatusToast(
          `Root (1) locked at #${picked + 1} — now fill the other notes (tap locked #${picked + 1} anytime to hear 1)`,
          { tone: 'info', durationMs: 3600 }
        );
      } else {
        this.el.rootTryFeedback.textContent = `Note #${picked + 1} has tension — keep listening for where the melody settles home (or tap Drone Hint).`;
        this.el.rootTryFeedback.classList.remove('hidden');
        const midi = degreeToMidi(this.tonicMidi, note.degree, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.55, 0.65);
      }
      return;
    }

    // Final Evaluation
    const notes = this.melody.notes;
    let correctCount = 0;
    let totalCount = notes.length;
    const missedIndices = [];
    let roundDetails = undefined;

    if (task === 'find-root') {
      const tonicIndices = notes.map((nt, i) => (nt.degree === 1 ? i : -1)).filter((i) => i !== -1);
      if (this.noOnesSelected) {
        if (tonicIndices.length === 0) {
          correctCount = 1;
          totalCount = 1;
        } else {
          correctCount = 0;
          totalCount = tonicIndices.length;
          missedIndices.push(...tonicIndices);
        }
      } else {
        const userSet = this.selectedRootIndices;
        let truePos = 0;
        let falsePos = 0;
        notes.forEach((nt, i) => {
          const isTonic = nt.degree === 1;
          const picked = userSet.has(i);
          if (isTonic && picked) truePos += 1;
          if (!isTonic && picked) {
            falsePos += 1;
            missedIndices.push(i);
          }
          if (isTonic && !picked) {
            missedIndices.push(i);
          }
        });
        totalCount = tonicIndices.length + falsePos;
        correctCount = truePos;
      }
    } else if (task === 'contour') {
      const actual = computeContour(notes, this.melody.mode);
      totalCount = actual.length;
      actual.forEach((dir, i) => {
        if (this.contourEntries[i] === dir) {
          correctCount += 1;
        } else {
          missedIndices.push(i + 1);
        }
      });
    } else {
      const grade = gradeDegreeAttempt(notes, this.degreeEntries);
      correctCount = grade.correctCount;
      totalCount = grade.totalCount;
      missedIndices.push(...grade.missedIndices);
      roundDetails = {
        missedDegrees: grade.missedDegrees,
        testedDegrees: grade.testedDegrees,
        mode: this.melody.mode,
      };
    }

    const accuracy = totalCount > 0 ? correctCount / totalCount : 1;
    const wasMastered = isLevelMastered(this.progress, this.level.id);
    const melodyTitle = this.melody.isFamiliar ? this.melody.title : 'Fresh phrase';
    const finalDetails = roundDetails
      ? { ...roundDetails, title: melodyTitle }
      : { mode: this.melody.mode, title: melodyTitle };

    this.progress = recordRoundResult(this.progress, this.level.id, accuracy, finalDetails);
    saveProgress(this.progress);

    const nowMastered = isLevelMastered(this.progress, this.level.id);
    if (!wasMastered && nowMastered && this.level.id < LEVELS.length) {
      this.newlyMasteredLevelId = this.level.id;
    }

    this.submitted = true;
    this.lastResult = { correctCount, totalCount, accuracy, missedIndices, resolveCursor: 0 };

    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.hideResolutionStrip();

    this.el.inputZone.classList.add('hidden');
    this.el.feedbackPanel.classList.remove('hidden');

    this.renderHeader();
    this.renderLevelProgressStrip();
    this.renderPhaseBar();
    this.renderTransport();
    this.renderSlots();
    this.renderContourSvg();
    this.renderFeedbackPanel();
    this.renderLevelRail();
    this.syncTopControls();
  }

  renderFeedbackPanel() {
    const { correctCount, totalCount, accuracy, missedIndices } = this.lastResult;
    const isPerfect = accuracy >= 0.999;
    const task = this.level.taskType;
    const isTranscribe = task === 'transcribe' || task === 'root-then-transcribe';

    this.el.feedbackBadge.className = `feedback-badge${isPerfect ? '' : accuracy >= 0.6 ? ' partial' : ' missed'}`;
    this.el.feedbackBadge.textContent = isPerfect
      ? 'Perfect'
      : accuracy >= 0.6
        ? 'Close'
        : 'Keep Listening';

    let detailUnit = 'notes';
    if (task === 'contour') {
      detailUnit = 'steps';
    } else if (task === 'find-root') {
      const hasTonics = this.melody.notes.some((nt) => nt.degree === 1);
      detailUnit = !hasTonics && this.noOnesSelected ? 'no-1s match' : 'tonic matches';
    }

    this.el.feedbackDetail.textContent = `${correctCount}/${totalCount} ${detailUnit} · ${getKeyName(this.tonicMidi, this.melody.mode)}`;

    // Post-check hint above slots
    if (missedIndices.length > 0) {
      this.el.postCheckHint.textContent = task === 'contour'
        ? 'Tap any dot or note card to hear it — missed steps resolve → 1.'
        : 'Tap any note card to hear it — missed notes resolve → 1.';
    } else {
      this.el.postCheckHint.textContent = 'Tap any note card or dot to hear its pitch again.';
    }
    this.el.postCheckHint.classList.remove('hidden');

    // Insight copy (plus octave marker explanation when applicable)
    const titlePrefix = this.melody.isFamiliar
      ? `<strong>${this.melody.title}</strong> (${this.melody.composer}) — `
      : '<strong>Musical note</strong> — ';
    const hasOctaveShifts = task !== 'contour' && this.melody.notes.some((nt) => (nt.octave || 0) !== 0);
    const octaveNote = hasOctaveShifts
      ? ' Arrows (↓/↑) mark notes in lower or higher octaves.'
      : '';
    const tipSuffix = missedIndices.length > 0
      ? ' Tap any red note or <em>Resolve Missed → 1</em> to hear how it pulls home.'
      : '';
    this.el.feedbackInsight.innerHTML = `${titlePrefix}${this.melody.insight}${octaveNote}${tipSuffix}`;

    // Comparative playback + resolve controls
    const showCompare = isTranscribe && missedIndices.length > 0;
    this.el.hearYoursBtn.classList.toggle('hidden', !showCompare);
    this.el.hearActualBtn.classList.toggle('hidden', !showCompare);
    this.el.resolveMissedBtn.classList.toggle('hidden', missedIndices.length === 0);
    this.renderTransport();

    // Level mastery banner
    if (this.newlyMasteredLevelId) {
      const nextLvl = getLevelById(this.newlyMasteredLevelId + 1);
      this.el.levelUpText.textContent = `Level ${this.newlyMasteredLevelId} mastered! Ready for Level ${nextLvl.id}: ${nextLvl.shortName}.`;
      this.el.levelUpBanner.classList.remove('hidden');
    } else {
      this.el.levelUpBanner.classList.add('hidden');
    }
  }

  resolveNextMissed() {
    if (!this.lastResult || this.lastResult.missedIndices.length === 0) return;
    const idx = this.lastResult.missedIndices[this.lastResult.resolveCursor % this.lastResult.missedIndices.length];
    this.lastResult.resolveCursor += 1;
    this.playNoteResolution(idx);
  }

  playNoteResolution(noteIndex) {
    const note = this.melody.notes[noteIndex];
    const mode = this.melody.mode;
    const path = getResolutionPath(note.degree, note.octave, mode);
    const pathText = path.map((s) => formatDegree(s.degree, mode, s.octave, true)).join(' → ');

    this.showStatusToast(`Note #${noteIndex + 1} resolves home: ${pathText}`);

    this.audio.playResolution(this.tonicMidi, note.degree, note.octave, mode, (step) => {
      if (!step) {
        this.toastTimer = setTimeout(() => this.hideResolutionStrip(), 900);
      }
    });
  }

  hideResolutionStrip() {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.el.resolutionStrip.classList.add('hidden');
    this.el.resolutionStrip.classList.remove('info');
  }

  // =========================================================================
  // Active-Level Milestone Strip & Progress Monitor Modal
  // =========================================================================

  renderLevelProgressStrip() {
    if (!this.el.levelProgressStrip) return;
    const overview = getProgressOverview(this.progress);
    const row = overview.levelRows.find((r) => r.id === this.level.id) || overview.levelRows[0];
    const filledCount = Math.min(row.perfect, row.goal);

    this.el.levelProgressStrip.classList.toggle('mastered', row.mastered);
    this.el.milestoneDots.innerHTML = '';
    for (let i = 0; i < row.goal; i++) {
      const dot = document.createElement('span');
      dot.className = `milestone-dot${i < filledCount ? ' filled' : ''}`;
      this.el.milestoneDots.appendChild(dot);
    }

    if (row.mastered) {
      this.el.levelProgressText.textContent = row.recentAccuracy !== null
        ? `Mastered ✓ · ${row.recentAccuracy}% recent accuracy`
        : 'Mastered ✓';
    } else if (row.attempts === 0) {
      this.el.levelProgressText.textContent = `0 / ${row.goal} clean rounds to master Level ${row.id}`;
    } else {
      const accSuffix = row.recentAccuracy !== null ? ` · ${row.recentAccuracy}% recent accuracy` : '';
      this.el.levelProgressText.textContent = `${filledCount} / ${row.goal} clean rounds${accSuffix}`;
    }

    this.el.levelProgressFill.style.width = `${row.mastery}%`;
  }

  openProgressModal() {
    if (this.modalOpen) this.closeColorsModal();
    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.lastFocusedBeforeModal = document.activeElement;
    this.progressModalOpen = true;
    this.progressMode = this.level.mode || 'major';
    this.disarmReset();
    this.el.progressModal.classList.remove('hidden');
    this.renderProgressModal();
    this.el.progressCloseBtn.focus();
  }

  closeProgressModal() {
    this.progressModalOpen = false;
    this.disarmReset();
    this.el.progressModal.classList.add('hidden');
    this.renderTransport();
    if (this.lastFocusedBeforeModal && typeof this.lastFocusedBeforeModal.focus === 'function') {
      this.lastFocusedBeforeModal.focus();
    }
    this.lastFocusedBeforeModal = null;
  }

  disarmReset() {
    if (this.resetArmTimer) {
      clearTimeout(this.resetArmTimer);
      this.resetArmTimer = null;
    }
    this.resetArmed = false;
    if (this.el.progressResetBtn) {
      this.el.progressResetBtn.textContent = 'Reset progress';
      this.el.progressResetBtn.removeAttribute('data-armed');
    }
  }

  handleTwoStepReset() {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.el.progressResetBtn.textContent = 'Confirm reset? (click again)';
      this.el.progressResetBtn.setAttribute('data-armed', 'true');
      this.resetArmTimer = setTimeout(() => this.disarmReset(), 4000);
      return;
    }

    const theme = this.progress.settings.theme;
    this.progress = createEmptyProgress();
    this.progress.settings.theme = theme;
    saveProgress(this.progress);
    this.level = getLevelById(1);
    this.renderLevelRail();
    this.syncTopControls();
    this.closeProgressModal();
    this.loadNewMelody({ autoplay: false });
  }

  renderProgressModal() {
    const overview = getProgressOverview(this.progress);

    // 4 KPI Summary Tiles
    this.el.kpiMelodiesVal.textContent = String(overview.totalCompleted);
    this.el.kpiMelodiesSub.textContent = `Today: ${overview.todayCount}`;

    this.el.kpiAccuracyVal.textContent = overview.overallAccuracy !== null ? `${overview.overallAccuracy}%` : '—';
    this.el.kpiAccuracySub.textContent = overview.recentHistory.length > 0
      ? `Last ${overview.recentHistory.length} rounds`
      : 'No rounds yet';

    this.el.kpiStreakVal.textContent = String(overview.streak);
    this.el.kpiStreakSub.textContent = `Best: ${overview.bestStreak}`;

    this.el.kpiMasteredVal.textContent = `${overview.masteredCount} / ${overview.totalLevels}`;
    this.el.kpiMasteredSub.textContent = `Active: L${this.level.id}`;

    // Recent 20-Round Accuracy Sparkline
    this.el.progressTrendMeta.textContent = `Last ${overview.recentHistory.length} rounds`;
    this.el.progressSparkline.innerHTML = '';
    if (overview.recentHistory.length === 0) {
      this.el.progressSparkline.innerHTML = '<div class="sparkline-empty">Complete your first round to see your accuracy trend.</div>';
    } else {
      for (const item of overview.recentHistory) {
        const pct = Math.round((item.accuracy || 0) * 100);
        const cls = item.accuracy >= 0.999 ? 'perfect' : item.accuracy >= 0.6 ? 'partial' : 'missed';
        const bar = document.createElement('div');
        bar.className = `spark-bar ${cls}`;
        bar.style.height = `${Math.max(12, pct)}%`;
        bar.title = `L${item.levelId}${item.title ? ` · ${item.title}` : ''} — ${pct}%`;
        bar.setAttribute('aria-label', bar.title);
        this.el.progressSparkline.appendChild(bar);
      }
    }

    // Scale-Degree Ear Profile
    this.el.progressModeBtns.forEach((btn) => {
      const active = btn.dataset.progressMode === this.progressMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const labels = DEGREE_LABELS[this.progressMode];
    const profile = overview.degreeProfile[this.progressMode];
    this.el.progressDegreeGrid.innerHTML = '';

    for (const item of profile) {
      const col = document.createElement('div');
      const unseen = item.seen === 0;
      col.className = `degree-prof-col${item.isFocus ? ' is-focus' : ''}${unseen ? ' is-unseen' : ''}`;
      const barPct = item.accuracyPct !== null ? Math.max(8, item.accuracyPct) : 10;
      col.title = unseen
        ? `${labels[item.degree]}: not yet tested`
        : `${labels[item.degree]}: ${item.accuracyPct}% across ${item.seen} notes${item.isFocus ? ' (adaptive focus)' : ''}`;
      col.innerHTML = `
        <div class="degree-prof-bar-wrap" aria-hidden="true">
          <div class="degree-prof-bar-fill" style="height:${barPct}%"></div>
        </div>
        <span class="degree-prof-label">${labels[item.degree]}</span>
        <span class="degree-prof-pct">${item.accuracyPct !== null ? `${item.accuracyPct}%` : '—'}</span>
        <span class="degree-prof-seen">${unseen ? 'unseen' : `${item.seen}×`}</span>
      `;
      this.el.progressDegreeGrid.appendChild(col);
    }

    // 8-Level Mastery Breakdown
    this.el.progressLevelList.innerHTML = '';
    for (const row of overview.levelRows) {
      const isActive = row.id === this.level.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `progress-level-row${isActive ? ' active' : ''}${row.mastered ? ' mastered' : ''}`;
      btn.innerHTML = `
        <span class="progress-lvl-num">L${row.id}</span>
        <span class="progress-lvl-info">
          <span class="progress-lvl-name">${row.shortName}</span>
          <span class="progress-lvl-bar"><span class="progress-lvl-fill" style="width:${row.mastery}%"></span></span>
        </span>
        <span class="progress-lvl-clean">${Math.min(row.perfect, row.goal)}/${row.goal} clean</span>
        <span class="progress-lvl-status">${row.mastered ? 'Mastered ✓' : `${row.mastery}%`}</span>
      `;
      btn.addEventListener('click', () => {
        this.closeProgressModal();
        this.selectLevel(row.id);
      });
      this.el.progressLevelList.appendChild(btn);
    }
  }

  // =========================================================================
  // Degree Guide Reference Modal
  // =========================================================================

  openColorsModal() {
    if (this.progressModalOpen) this.closeProgressModal();
    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.lastFocusedBeforeModal = document.activeElement;
    this.modalOpen = true;
    this.modalMode = this.melody?.mode || 'major';
    this.modalTonicMidi = 60;
    this.modalDroneOn = this.audio.droneActive;
    this.el.colorsModal.classList.remove('hidden');
    this.renderColorsModal();
    this.el.colorsCloseBtn.focus();
  }

  closeColorsModal() {
    this.modalOpen = false;
    this.el.colorsModal.classList.add('hidden');
    if (this.droneEnabled && this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    } else if (!this.droneEnabled) {
      this.audio.stopDrone();
    }
    this.renderTransport();
    if (this.lastFocusedBeforeModal && typeof this.lastFocusedBeforeModal.focus === 'function') {
      this.lastFocusedBeforeModal.focus();
    }
    this.lastFocusedBeforeModal = null;
  }

  getModalFocusableElements(modalEl = this.el.colorsModal) {
    return Array.from(
      modalEl.querySelectorAll(
        'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )
    );
  }

  renderColorsModal() {
    this.el.refModeBtns.forEach((btn) => {
      const active = btn.dataset.refMode === this.modalMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.el.modalDroneBtn.classList.toggle('active', this.modalDroneOn);
    this.el.modalDroneBtn.setAttribute('aria-pressed', String(this.modalDroneOn));
    if (this.el.modalKeyPill) {
      this.el.modalKeyPill.textContent = getKeyName(this.modalTonicMidi, this.modalMode);
    }

    const labels = DEGREE_LABELS[this.modalMode];
    const colors = DEGREE_COLORS[this.modalMode];
    const weakSummary = getWeakestDegreesSummary(this.progress, this.modalMode, 3);
    const weakDegrees = new Set(weakSummary.map((item) => item.degree));

    if (this.el.modalFocusBanner) {
      if (weakSummary.length > 0) {
        const list = weakSummary
          .map((w) => `${labels[w.degree]} (${Math.round(w.accuracy * 100)}%)`)
          .join(' · ');
        this.el.modalFocusBanner.textContent = `Focus areas in ${this.modalMode}: ${list}`;
        this.el.modalFocusBanner.classList.remove('hidden');
      } else {
        this.el.modalFocusBanner.classList.add('hidden');
      }
    }

    this.el.colorList.innerHTML = '';

    for (let deg = 1; deg <= 7; deg++) {
      const isFocus = weakDegrees.has(deg);
      const row = document.createElement('div');
      row.className = `color-row${isFocus ? ' is-focus' : ''}`;
      row.innerHTML = `
        <span class="color-deg">${labels[deg]}</span>
        <div class="color-info">
          <div class="color-name-row">
            <span class="color-name">${colors[deg].name}</span>
            ${isFocus ? '<span class="color-focus-badge">Focus</span>' : ''}
          </div>
          <span class="color-desc">${colors[deg].hint}</span>
        </div>
        <button type="button" class="btn-subtle" data-action="play" aria-label="Play degree ${labels[deg]}">Play</button>
        <button type="button" class="btn-subtle" data-action="resolve" aria-label="Resolve degree ${labels[deg]} to 1">${deg === 1 ? 'Home' : 'Resolve → 1'}</button>
      `;

      row.querySelector('[data-action="play"]').addEventListener('click', () => {
        const midi = degreeToMidi(this.modalTonicMidi, deg, 0, this.modalMode);
        this.audio.playSingleNote(midi, 0.85, 0.76);
      });

      row.querySelector('[data-action="resolve"]').addEventListener('click', () => {
        this.audio.playResolution(this.modalTonicMidi, deg, 0, this.modalMode);
      });

      this.el.colorList.appendChild(row);
    }
  }

  // =========================================================================
  // Keyboard Shortcuts
  // =========================================================================

  handleKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape') {
      if (this.progressModalOpen) {
        this.closeProgressModal();
      } else if (this.modalOpen) {
        this.closeColorsModal();
      } else if (this.audio.isPlaying) {
        this.togglePlay();
      }
      return;
    }

    if (this.progressModalOpen) {
      if (e.key === 'Tab') {
        const focusables = this.getModalFocusableElements(this.el.progressModal);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (this.modalOpen) {
      if (e.key === 'Tab') {
        const focusables = this.getModalFocusableElements(this.el.colorsModal);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
        return;
      }

      if (/^[1-7]$/.test(e.key)) {
        e.preventDefault();
        const deg = Number(e.key);
        const midi = degreeToMidi(this.modalTonicMidi, deg, 0, this.modalMode);
        this.audio.playSingleNote(midi, 0.85, 0.76);
      }
      return;
    }

    // Spacebar: Play / Stop (unless focused on an interactive button other than Play)
    if (e.code === 'Space') {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'BUTTON' && document.activeElement !== this.el.playBtn) {
        return;
      }
      e.preventDefault();
      this.togglePlay();
      return;
    }

    const key = e.key.toLowerCase();

    if (key === 'r') {
      e.preventDefault();
      this.playCurrentMelody();
      return;
    }
    if (key === 'l') {
      e.preventDefault();
      this.toggleLoop();
      return;
    }
    if (key === 'd') {
      e.preventDefault();
      this.toggleDrone();
      return;
    }
    if (key === 't') {
      e.preventDefault();
      this.audio.playTonicAnchor(this.tonicMidi, this.melody.mode);
      return;
    }
    if (key === 'g') {
      e.preventDefault();
      this.openColorsModal();
      return;
    }
    if (key === 'p') {
      e.preventDefault();
      this.openProgressModal();
      return;
    }

    if (e.key === 'Enter') {
      if (this.submitted) {
        const activeBtn = document.activeElement;
        if (activeBtn && activeBtn.tagName === 'BUTTON' && activeBtn !== this.el.nextBtn) {
          return;
        }
        e.preventDefault();
        this.loadNewMelody({ autoplay: true });
      } else if (!this.el.checkBtn.disabled) {
        e.preventDefault();
        this.handlePrimarySubmit();
      }
      return;
    }

    if (this.submitted) return;

    if (e.key === 'Backspace') {
      e.preventDefault();
      this.handleUndo();
      return;
    }

    const task = this.level.taskType;

    if (task === 'find-root' && key === 'n') {
      e.preventDefault();
      this.toggleNoOnes();
      return;
    }

    // Contour arrow shortcuts
    if (task === 'contour') {
      if (e.key === 'ArrowUp' || key === 'w') {
        e.preventDefault();
        this.enterContour('up');
      } else if (e.key === 'ArrowRight' || key === 's') {
        e.preventDefault();
        this.enterContour('same');
      } else if (e.key === 'ArrowDown' || key === 'x') {
        e.preventDefault();
        this.enterContour('down');
      }
      return;
    }

    // Slot-index number keys in Find-Root / Level 6 Phase 1
    if (task === 'find-root' || (task === 'root-then-transcribe' && this.rootPhase === 'find-root')) {
      if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < this.melody.notes.length) {
          e.preventDefault();
          this.handleSlotClick(idx);
        }
      }
      return;
    }

    // Transcribe degree keys 1..7 + cursor movement
    if (/^[1-7]$/.test(e.key)) {
      e.preventDefault();
      this.enterDegree(Number(e.key));
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      for (let i = this.cursor - 1; i >= 0; i--) {
        if (!this.lockedRootIndices.has(i)) {
          this.cursor = i;
          this.renderSlots();
          this.renderContourSvg();
          break;
        }
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      for (let i = this.cursor + 1; i < this.degreeEntries.length; i++) {
        if (!this.lockedRootIndices.has(i)) {
          this.cursor = i;
          this.renderSlots();
          this.renderContourSvg();
          break;
        }
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__tonicApp = new TonicApp();
});
