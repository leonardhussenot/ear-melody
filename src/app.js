import { AudioEngine } from './audio.js';
import { pickMelodyForLevel } from './generator.js';
import { LEVELS, getLevelById } from './levels.js';
import {
  buildProgressExport,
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
  deriveContourFromHeights,
  fitTonicToRegister,
  formatDegree,
  getKeyName,
  getResolutionPath,
  gradeDegreeAttempt,
  noteRelativeSemitone,
  pickComfortableTonic,
} from './theory.js';

const SPEEDS = [0.75, 1.0, 1.2];
const SPEED_LABELS = { 0.75: '0.75×', 1: '1.0×', 1.2: '1.2×' };
const DIR_SYMBOLS = { up: '↑', same: '→', down: '↓' };
const SNAP_NEIGHBOR = 0.065;
const SNAP_HOME = 0.055;
const CONTOUR_EPS = 0.015;
const DRAG_THRESHOLD_PX = 5;

const LEVEL_TAGS = {
  1: 'Tap 1s · Drone',
  2: 'Drag contour line',
  3: '1 note · Blend vs 5th',
  4: 'Home vs Open phrases',
  5: 'Triad · 1 3 5',
  6: 'Stepwise · 1–5',
  7: '1 note · 5, 6, 7 vs 1',
  8: 'Full major · 1–7',
  9: 'No drone · Check 1',
  10: 'Minor + drone',
  11: 'Full minor · solo',
};

const FLASH_HINTS = {
  1: 'Blends into drone',
  5: 'Power fifth',
  6: 'Sighs down to 5',
  7: 'Pulls up to 1',
};

class TonicApp {
  constructor() {
    this.audio = new AudioEngine();
    this.progress = loadProgress();
    this.recentMelodyIds = [];

    // View state: 'menu' | 'practice'
    this.currentView = 'menu';
    this.detailsExpanded = false;
    this.progressMode = 'major';
    this.resetArmed = false;
    this.resetArmTimer = null;

    // Active level & round state
    this.level = getLevelById(this.progress.currentLevelId);
    this.melody = null;
    this.tonicMidi = 60;
    this.droneEnabled = this.level.defaultDrone;
    this.playingIndex = -1;
    this.playingPass = null; // 'actual' | 'yours' | 'cadence' | null
    this.needsCadence = false;
    this.lastFlashKey = null;
    this.flashChoice = null;
    this.toastTimer = null;

    // Answering state
    this.submitted = false;
    this.noOnesSelected = false; // Level 1 explicit "No 1s"
    this.selectedRootIndices = new Set(); // Level 1
    this.verifiedHomeIndices = new Set(); // L6/L8 optional "Check 1" verified tonic indices
    this.sketchY = []; // normalized 0..1 (0 = bottom/low, 1 = top/high)
    this.sketchTouched = false;
    this.sketchHistory = []; // undo stack of sketchY snapshots (for L2)
    this.contourEntries = []; // derived live in L2 from sketchY
    this.degreeEntries = []; // L3–L8 user-entered degrees (1..7 | null)
    this.cursor = 0;
    this.lastResult = null;
    this.newlyMasteredLevelId = null;

    // Pointer drag state on contour SVG
    this.dragState = null; // { pointerId, idx, startX, startY, moved, snapToIdx, snapHomeY, snapshot }

    // Degree Guide modal state
    this.modalOpen = false;
    this.modalMode = 'major';
    this.modalTonicMidi = 60;
    this.modalDroneOn = false;
    this.lastFocusedBeforeModal = null;

    this.cacheDom();
    this.applyTheme();
    this.bindEvents();
    this.syncSourceControls();
    this.renderMenuView();
    this.showView('menu');
  }

  isFlashMode() {
    return this.level.taskType === 'flash-single';
  }

  isUnifiedMode() {
    return this.level.taskType === 'transcribe' || this.level.taskType === 'root-then-transcribe';
  }

  isAlignedMode() {
    return this.level.taskType === 'contour' || this.isUnifiedMode();
  }

  currentRegister() {
    return this.melody?.register === 'bass' ? 'bass' : 'melody';
  }

  currentVoice() {
    return this.currentRegister() === 'bass' ? 'bass' : 'piano';
  }

  cacheDom() {
    this.el = {
      // Views
      menuView: document.getElementById('menu-view'),
      practiceView: document.getElementById('practice-view'),

      // Main Menu
      menuGuideBtn: document.getElementById('menu-guide-btn'),
      themeBtn: document.getElementById('theme-btn'),
      themeIcon: document.getElementById('theme-icon'),
      progressDetailsBtn: document.getElementById('progress-details-btn'),
      progressDetails: document.getElementById('progress-details'),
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
      progressModeBtns: Array.from(document.querySelectorAll('[data-progress-mode]')),
      progressDegreeGrid: document.getElementById('progress-degree-grid'),
      progressExportBtn: document.getElementById('progress-export-btn'),
      progressExportFallback: document.getElementById('progress-export-fallback'),
      progressExportText: document.getElementById('progress-export-text'),
      progressResetBtn: document.getElementById('progress-reset-btn'),
      menuLevelGrid: document.getElementById('menu-level-grid'),

      // Practice Top Bar
      backMenuBtn: document.getElementById('back-menu-btn'),
      stageTitle: document.getElementById('stage-title'),
      milestoneDots: document.getElementById('milestone-dots'),
      keyLockBtn: document.getElementById('key-lock-btn'),
      keyBadge: document.getElementById('key-badge'),
      colorsBtn: document.getElementById('colors-btn'),

      // Options Strip
      droneBtn: document.getElementById('drone-btn'),
      droneLabel: document.getElementById('drone-label'),
      tonicBtn: document.getElementById('tonic-btn'),
      cadenceBtn: document.getElementById('cadence-btn'),
      loopBtn: document.getElementById('loop-btn'),
      speedBtn: document.getElementById('speed-btn'),
      speedLabel: document.getElementById('speed-label'),
      titleVisBtn: document.getElementById('title-visibility-btn'),
      checkHomeBtn: document.getElementById('check-home-btn'),
      skipBtn: document.getElementById('skip-btn'),
      melodyTag: document.getElementById('melody-tag'),

      // Visual Stage
      flashStage: document.getElementById('flash-stage'),
      flashOrb: document.getElementById('flash-orb'),
      flashOrbSymbol: document.getElementById('flash-orb-symbol'),
      flashOrbSub: document.getElementById('flash-orb-sub'),
      contourFrame: document.getElementById('contour-frame'),
      contourSvg: document.getElementById('contour-svg'),
      slotsContainer: document.getElementById('slots-container'),
      compareRows: document.getElementById('compare-rows'),
      resolutionStrip: document.getElementById('resolution-strip'),

      // Input Zone
      inputZone: document.getElementById('input-zone'),
      tapPrompt: document.getElementById('tap-prompt'),
      tapPromptText: document.getElementById('tap-prompt-text'),
      noOnesBtn: document.getElementById('no-ones-btn'),
      rootTryFeedback: document.getElementById('root-try-feedback'),
      flashPad: document.getElementById('flash-pad'),
      degreePad: document.getElementById('degree-pad'),

      // Post-Check Feedback
      feedbackPanel: document.getElementById('feedback-panel'),
      feedbackBadge: document.getElementById('feedback-badge'),
      feedbackDetail: document.getElementById('feedback-detail'),
      hearYoursBtn: document.getElementById('hear-yours-btn'),
      resolveMissedBtn: document.getElementById('resolve-missed-btn'),
      feedbackInsight: document.getElementById('feedback-insight'),
      levelUpBanner: document.getElementById('level-up-banner'),
      levelUpText: document.getElementById('level-up-text'),
      levelUpBtn: document.getElementById('level-up-btn'),

      // Persistent Right-Thumb Bottom Action Dock
      dockLeftAnswering: document.getElementById('dock-left-answering'),
      undoBtn: document.getElementById('undo-btn'),
      clearBtn: document.getElementById('clear-btn'),
      playBtn: document.getElementById('play-btn'),
      playIcon: document.getElementById('play-icon'),
      playLabel: document.getElementById('play-label'),
      checkBtn: document.getElementById('check-btn'),
      checkLabel: document.getElementById('check-label'),
      nextBtn: document.getElementById('next-btn'),

      // Degree Guide Modal
      colorsModal: document.getElementById('colors-modal'),
      colorsCloseBtn: document.getElementById('colors-close-btn'),
      refModeBtns: Array.from(document.querySelectorAll('[data-ref-mode]')),
      modalKeyPill: document.getElementById('modal-key-pill'),
      modalDroneBtn: document.getElementById('modal-drone-btn'),
      modalFocusBanner: document.getElementById('modal-focus-banner'),
      colorList: document.getElementById('color-list'),
    };
  }

  bindEvents() {
    // Belt-and-suspenders iOS double-tap zoom guard
    window.addEventListener(
      'dblclick',
      (e) => {
        if (e.target.closest('button, [role="button"]')) {
          e.preventDefault();
        }
      },
      { passive: false }
    );

    window.addEventListener('resize', () => {
      if (this.currentView === 'practice' && this.melody) {
        this.renderContourSvg();
      }
    });

    // Main Menu controls
    this.el.menuGuideBtn.addEventListener('click', () => this.openColorsModal());

    this.el.themeBtn.addEventListener('click', () => {
      this.progress.settings.theme = this.progress.settings.theme === 'dark' ? 'light' : 'dark';
      saveProgress(this.progress);
      this.applyTheme();
    });

    this.el.progressDetailsBtn.addEventListener('click', () => {
      this.detailsExpanded = !this.detailsExpanded;
      this.el.progressDetails.classList.toggle('hidden', !this.detailsExpanded);
      this.el.progressDetailsBtn.setAttribute('aria-expanded', String(this.detailsExpanded));
      this.el.progressDetailsBtn.textContent = this.detailsExpanded
        ? 'Hide Details ▴'
        : 'Ear Profile & Trend ▾';
      if (this.detailsExpanded) {
        this.renderProgressDetails();
      }
    });

    this.el.progressModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.progressMode = btn.dataset.progressMode;
        this.renderProgressDetails();
      });
    });

    this.el.progressExportBtn.addEventListener('click', () => this.handleExportProgress());
    this.el.progressResetBtn.addEventListener('click', () => this.handleTwoStepReset());

    // Practice Navigation & Controls
    this.el.backMenuBtn.addEventListener('click', () => this.returnToMenu());
    this.el.colorsBtn.addEventListener('click', () => this.openColorsModal());

    this.el.keyLockBtn.addEventListener('click', () => {
      this.progress.settings.newKeyEachRound = !this.progress.settings.newKeyEachRound;
      saveProgress(this.progress);
      this.renderHeader();
    });

    this.el.droneBtn.addEventListener('click', () => this.toggleDrone());
    this.el.tonicBtn.addEventListener('click', () => {
      this.audio.playTonicAnchor(this.tonicMidi, this.currentVoice());
    });
    this.el.cadenceBtn.addEventListener('click', () => this.playCadenceOnly());
    this.el.loopBtn.addEventListener('click', () => this.toggleLoop());
    this.el.speedBtn.addEventListener('click', () => this.cycleSpeed());
    this.el.titleVisBtn.addEventListener('click', () => {
      this.progress.settings.showFamiliarTitle = !this.progress.settings.showFamiliarTitle;
      saveProgress(this.progress);
      this.renderMelodyTag();
    });
    this.el.checkHomeBtn.addEventListener('click', () => this.verifyPinnedHomes());
    this.el.skipBtn.addEventListener('click', () => this.loadNewMelody({ autoplay: false }));

    // Tactile Pointer Dragging on Contour SVG
    this.el.contourSvg.addEventListener('pointerdown', (e) => this.handleSvgPointerDown(e));
    this.el.contourSvg.addEventListener('pointermove', (e) => this.handleSvgPointerMove(e));
    this.el.contourSvg.addEventListener('pointerup', (e) => this.handleSvgPointerUp(e));
    this.el.contourSvg.addEventListener('pointercancel', (e) => this.handleSvgPointerUp(e));
    this.el.contourSvg.addEventListener('keydown', (e) => {
      if (!this.submitted) return;
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const dot = e.target.closest('[data-note-idx]');
      if (dot) {
        e.preventDefault();
        this.handleSlotClick(Number(dot.dataset.noteIdx));
      }
    });

    // Level 1 toggle & Flash Drill orb tap
    this.el.noOnesBtn.addEventListener('click', () => this.toggleNoOnes());
    this.el.flashOrb.addEventListener('click', () => this.togglePlay());

    // Post-check comparison
    this.el.hearYoursBtn.addEventListener('click', () => this.togglePlayYours());
    this.el.resolveMissedBtn.addEventListener('click', () => this.resolveNextMissed());
    this.el.levelUpBtn.addEventListener('click', () => {
      const nextId = Math.min(LEVELS.length, this.level.id + 1);
      this.openLevel(nextId);
    });

    // Right-Thumb Bottom Action Dock
    this.el.undoBtn.addEventListener('click', () => this.handleUndo());
    this.el.clearBtn.addEventListener('click', () => this.handleClear());
    this.el.playBtn.addEventListener('click', () => this.togglePlay());
    this.el.checkBtn.addEventListener('click', () => this.handlePrimarySubmit());
    this.el.nextBtn.addEventListener('click', () => this.loadNewMelody({ autoplay: true }));

    // Degree Guide Modal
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

    window.addEventListener('keydown', (e) => this.handleKeyDown(e));
  }

  applyTheme() {
    const theme = this.progress.settings.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    this.el.themeIcon.textContent = theme === 'dark' ? '☀' : '◐';
    const meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#121211' : '#faf8f5');
    }
  }

  syncSourceControls() {
    const { speed, loop } = this.progress.settings;
    this.el.speedLabel.textContent = SPEED_LABELS[speed] || `${speed}×`;
    this.el.loopBtn.classList.toggle('active', loop);
    this.el.loopBtn.setAttribute('aria-pressed', String(loop));
    this.audio.setLoop(this.isFlashMode() ? false : loop);
  }

  showView(viewName) {
    this.currentView = viewName;
    this.el.menuView.classList.toggle('hidden', viewName !== 'menu');
    this.el.practiceView.classList.toggle('hidden', viewName !== 'practice');
    window.scrollTo(0, 0);
  }

  // =========================================================================
  // VIEW A: MAIN MENU
  // =========================================================================

  renderMenuView() {
    const overview = getProgressOverview(this.progress);

    this.el.kpiMelodiesVal.textContent = String(overview.totalCompleted);
    this.el.kpiMelodiesSub.textContent = `Today: ${overview.todayCount}`;

    this.el.kpiAccuracyVal.textContent = overview.overallAccuracy !== null
      ? `${overview.overallAccuracy}%`
      : '—';
    this.el.kpiAccuracySub.textContent = overview.recentHistory.length > 0
      ? `Last ${overview.recentHistory.length}`
      : 'No rounds yet';

    this.el.kpiStreakVal.textContent = String(overview.streak);
    this.el.kpiStreakSub.textContent = `Best: ${overview.bestStreak}`;

    this.el.kpiMasteredVal.textContent = `${overview.masteredCount} / ${overview.totalLevels}`;
    this.el.kpiMasteredSub.textContent = `Current: L${this.progress.currentLevelId}`;

    if (this.detailsExpanded) {
      this.renderProgressDetails();
    }

    this.el.menuLevelGrid.innerHTML = '';
    for (const row of overview.levelRows) {
      const isActive = row.id === this.progress.currentLevelId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `level-card${isActive ? ' active' : ''}${row.mastered ? ' mastered' : ''}`;
      btn.dataset.levelId = String(row.id);
      const statusText = row.mastered
        ? 'Mastered ✓'
        : `${Math.min(row.perfect, row.goal)}/${row.goal}`;
      btn.setAttribute(
        'aria-label',
        `Level ${row.id}: ${row.shortName}, ${statusText}, ${row.mastery}% mastery`
      );
      btn.innerHTML = `
        <div class="level-card-top">
          <span class="level-card-num">L${row.id}</span>
          <span class="level-card-status">${statusText}</span>
        </div>
        <div class="level-card-body">
          <span class="level-card-name">${row.shortName}</span>
          <span class="level-card-tag">${LEVEL_TAGS[row.id] || ''}</span>
        </div>
        <span class="level-card-bar"><span class="level-card-fill" style="width:${row.mastery}%"></span></span>
      `;
      btn.addEventListener('click', () => this.openLevel(row.id));
      this.el.menuLevelGrid.appendChild(btn);
    }
  }

  renderProgressDetails() {
    const overview = getProgressOverview(this.progress);

    this.el.progressTrendMeta.textContent = `Last ${overview.recentHistory.length}`;
    this.el.progressSparkline.innerHTML = '';
    if (overview.recentHistory.length === 0) {
      this.el.progressSparkline.innerHTML = '<div class="sparkline-empty">Play a round to see your trend.</div>';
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
      col.innerHTML = `
        <div class="degree-prof-bar-wrap" aria-hidden="true">
          <div class="degree-prof-bar-fill" style="height:${barPct}%"></div>
        </div>
        <span class="degree-prof-label">${labels[item.degree]}</span>
        <span class="degree-prof-pct">${item.accuracyPct !== null ? `${item.accuracyPct}%` : '—'}</span>
        <span class="degree-prof-seen">${unseen ? '—' : `${item.seen}×`}</span>
      `;
      this.el.progressDegreeGrid.appendChild(col);
    }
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

  async handleExportProgress() {
    const json = JSON.stringify(buildProgressExport(this.progress), null, 2);
    const btn = this.el.progressExportBtn;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(json);
        btn.textContent = 'Copied ✓';
        this.el.progressExportFallback.classList.add('hidden');
        setTimeout(() => {
          btn.textContent = 'Copy Stats';
        }, 2200);
        return;
      }
    } catch {
      // Fall through to selectable textarea fallback
    }
    this.el.progressExportText.value = json;
    this.el.progressExportFallback.classList.remove('hidden');
    this.el.progressExportText.focus();
    this.el.progressExportText.select();
    btn.textContent = 'Select & Copy';
  }

  handleTwoStepReset() {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.el.progressResetBtn.textContent = 'Confirm reset?';
      this.el.progressResetBtn.setAttribute('data-armed', 'true');
      this.resetArmTimer = setTimeout(() => this.disarmReset(), 4000);
      return;
    }

    const theme = this.progress.settings.theme;
    this.progress = createEmptyProgress();
    this.progress.settings.theme = theme;
    saveProgress(this.progress);
    this.level = getLevelById(1);
    this.disarmReset();
    this.syncSourceControls();
    this.renderMenuView();
  }

  // =========================================================================
  // VIEW B: FOCUSED LEVEL PRACTICE
  // =========================================================================

  openLevel(levelId) {
    this.audio.stopMelody();
    this.level = getLevelById(levelId);
    this.melody = null;
    this.progress.currentLevelId = levelId;
    saveProgress(this.progress);

    this.droneEnabled = this.level.defaultDrone;
    if (!this.droneEnabled) {
      this.audio.stopDrone();
    }

    this.showView('practice');
    this.loadNewMelody({ autoplay: false });
  }

  returnToMenu() {
    this.audio.stopMelody();
    this.audio.stopDrone();
    this.playingIndex = -1;
    this.playingPass = null;
    this.dragState = null;
    this.hideResolutionStrip();
    this.renderMenuView();
    this.showView('menu');
  }

  loadNewMelody({ autoplay = false } = {}) {
    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.submitted = false;
    this.lastResult = null;
    this.newlyMasteredLevelId = null;
    this.dragState = null;
    this.hideResolutionStrip();

    const prevKeyClass = this.melody && this.tonicMidi !== null
      ? ((this.tonicMidi % 12) + 12) % 12
      : null;
    const prevMode = this.melody?.mode || null;

    const melody = pickMelodyForLevel(
      this.level.id,
      'mixed',
      this.recentMelodyIds,
      { progress: this.progress, lastFlashKey: this.lastFlashKey }
    );
    this.melody = melody;
    this.recentMelodyIds = [...this.recentMelodyIds, melody.id].slice(-14);
    if (this.isFlashMode() && melody.notes[0]) {
      this.lastFlashKey = `${melody.notes[0].degree}:${melody.notes[0].octave || 0}`;
    }

    const register = this.currentRegister();
    if (this.progress.settings.newKeyEachRound || !this.tonicMidi) {
      this.tonicMidi = pickComfortableTonic(melody.notes, melody.mode, this.tonicMidi, register);
    } else {
      this.tonicMidi = fitTonicToRegister(this.tonicMidi, register);
    }

    const nextKeyClass = ((this.tonicMidi % 12) + 12) % 12;
    const keyChanged = prevKeyClass === null || nextKeyClass !== prevKeyClass || melody.mode !== prevMode;
    this.needsCadence = Boolean(this.level.autoCadence && keyChanged);
    this.flashChoice = null;

    const n = melody.notes.length;
    this.noOnesSelected = false;
    this.selectedRootIndices = new Set();
    this.verifiedHomeIndices = new Set();
    this.sketchY = Array(n).fill(0.5);
    this.sketchTouched = false;
    this.sketchHistory = [];
    this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
    this.degreeEntries = Array(n).fill(null);
    this.cursor = 0;

    if (this.droneEnabled && this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    } else if (!this.droneEnabled) {
      this.audio.stopDrone();
    }

    const isFlash = this.isFlashMode();
    this.el.rootTryFeedback.classList.add('hidden');
    this.el.feedbackPanel.classList.add('hidden');
    this.el.compareRows.classList.add('hidden');
    this.el.compareRows.innerHTML = '';
    this.el.hearYoursBtn.classList.add('hidden');
    this.el.contourFrame.classList.remove('is-submitted');
    this.el.inputZone.classList.remove('hidden');
    this.el.dockLeftAnswering.classList.toggle('hidden', isFlash);
    this.el.checkBtn.classList.toggle('hidden', isFlash);
    this.el.nextBtn.classList.add('hidden');

    this.renderHeader();
    this.renderMilestoneDots();
    this.renderTransport();
    this.renderFlashPad();
    this.renderDegreePad();
    this.renderInputVisibility();
    this.renderFlashStage();
    if (!isFlash) {
      if (!this.isUnifiedMode()) {
        this.renderSlots();
      }
      this.renderContourSvg();
    }
    this.updateActionButtons();
    this.syncSourceControls();

    if (autoplay) {
      if (this.droneEnabled) {
        this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
      }
      setTimeout(() => this.playCurrentMelody(), 180);
    }
  }

  renderHeader() {
    this.el.stageTitle.textContent = `L${this.level.id} · ${this.level.shortName}`;

    const locked = !this.progress.settings.newKeyEachRound;
    if (this.submitted || locked) {
      this.el.keyBadge.textContent = `${locked ? '🔒 ' : ''}${getKeyName(this.tonicMidi, this.melody.mode)}`;
    } else {
      this.el.keyBadge.textContent = 'Random key';
    }
    this.el.keyLockBtn.classList.toggle('active', locked);
    this.el.keyLockBtn.setAttribute('aria-pressed', String(locked));

    this.renderMelodyTag();
  }

  renderMilestoneDots() {
    const entry = this.progress.levels[this.level.id] || { perfect: 0 };
    const goal = this.level.masteryGoal;
    const filledCount = Math.min(entry.perfect, goal);
    const mastered = isLevelMastered(this.progress, this.level.id);

    this.el.milestoneDots.classList.toggle('mastered', mastered);
    this.el.milestoneDots.innerHTML = '';
    for (let i = 0; i < goal; i++) {
      const dot = document.createElement('span');
      dot.className = `milestone-dot${i < filledCount ? ' filled' : ''}`;
      this.el.milestoneDots.appendChild(dot);
    }
  }

  renderMelodyTag() {
    const isFamiliar = Boolean(this.melody?.isFamiliar);
    this.el.titleVisBtn.classList.toggle('hidden', !isFamiliar || this.submitted);

    if (!isFamiliar) {
      this.el.melodyTag.innerHTML = '';
      this.el.melodyTag.classList.add('hidden');
      return;
    }

    const showTitle = this.progress.settings.showFamiliarTitle;
    this.el.titleVisBtn.textContent = 'Title';
    this.el.titleVisBtn.setAttribute('aria-pressed', String(showTitle));
    this.el.titleVisBtn.classList.toggle('active', showTitle);

    if (showTitle && !this.submitted) {
      this.el.melodyTag.classList.remove('hidden');
      this.el.melodyTag.innerHTML = `<span class="melody-title-chip">♪ ${this.melody.title}</span>`;
    } else {
      this.el.melodyTag.innerHTML = '';
      this.el.melodyTag.classList.add('hidden');
    }
  }

  renderTransport() {
    const playingActual = this.audio.isPlaying && this.playingPass !== 'yours';
    const playingYours = this.audio.isPlaying && this.playingPass === 'yours';

    this.el.playBtn.classList.toggle('playing', playingActual);
    this.el.playIcon.textContent = playingActual ? '■' : '▶';
    this.el.playLabel.textContent = playingActual ? 'Stop' : 'Play';

    this.el.droneBtn.classList.toggle('active', this.droneEnabled);
    this.el.droneBtn.setAttribute('aria-pressed', String(this.droneEnabled));
    this.el.droneLabel.textContent = 'Drone';
    this.el.cadenceBtn.classList.toggle('active', this.playingPass === 'cadence');

    if (this.el.hearYoursBtn) {
      this.el.hearYoursBtn.textContent = playingYours ? '■ Stop' : '▶ Yours';
      this.el.hearYoursBtn.classList.toggle('active', playingYours);
    }

    // Show optional "Check 1" helper pill on no-drone transcription levels (L8 & L10)
    const showCheckHome = this.isUnifiedMode() && !this.level.defaultDrone && !this.submitted;
    this.el.checkHomeBtn.classList.toggle('hidden', !showCheckHome);
  }

  renderFlashPad() {
    if (!this.isFlashMode() || !this.melody) {
      this.el.flashPad.innerHTML = '';
      return;
    }
    const mode = this.melody.mode;
    const labels = DEGREE_LABELS[mode];
    const colors = DEGREE_COLORS[mode];
    const degrees = this.level.allowedDegrees;

    this.el.flashPad.dataset.count = String(degrees.length);
    this.el.flashPad.innerHTML = '';

    for (const deg of degrees) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `flash-btn${deg === 1 ? ' is-tonic' : ''}`;
      btn.dataset.flashDegree = String(deg);
      const title = colors[deg]?.name || '';
      const hint = FLASH_HINTS[deg] || colors[deg]?.hint || '';
      btn.setAttribute('aria-label', `${labels[deg]} ${title} ${hint}`);
      btn.innerHTML = `
        <span class="flash-btn-symbol">${labels[deg]}</span>
        <span class="flash-btn-title">${title}</span>
        <span class="flash-btn-hint">${hint}</span>
      `;
      btn.addEventListener('click', () => this.handleFlashAnswer(deg));
      this.el.flashPad.appendChild(btn);
    }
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
      btn.setAttribute('aria-label', `Degree ${labels[deg]}`);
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
    const isFindRoot = task === 'find-root';
    const isFlash = task === 'flash-single';
    const isUnified = this.isUnifiedMode();
    const isContour = task === 'contour';

    this.el.flashStage.classList.toggle('hidden', !isFlash);
    this.el.contourFrame.classList.toggle('hidden', isFlash);
    // Starting Level 4 (unified mode), movable SVG badges replace the separate answer squares
    this.el.slotsContainer.classList.toggle('hidden', isFlash || isUnified);
    this.el.compareRows.classList.toggle('hidden', !(isUnified && this.submitted));
    this.el.loopBtn.classList.toggle('hidden', isFlash);
    this.el.speedBtn.classList.toggle('hidden', isFlash);

    this.el.tapPrompt.classList.toggle('hidden', !isFindRoot);
    this.el.flashPad.classList.toggle('hidden', !isFlash);
    this.el.degreePad.classList.toggle('hidden', !isUnified);
    this.el.noOnesBtn.classList.toggle('hidden', !isFindRoot);

    this.el.contourFrame.classList.toggle('is-aligned', this.isAlignedMode());
    this.el.contourFrame.classList.toggle('is-contour-mode', isContour);
    this.el.contourFrame.classList.toggle('is-unified-mode', isUnified);
    this.el.contourFrame.classList.toggle('is-submitted', isUnified && this.submitted);
    this.el.contourSvg.classList.toggle('draggable', this.isAlignedMode() && !this.submitted);

    if (isFindRoot) {
      this.el.tapPromptText.innerHTML = 'Tap every <strong>1 (Home)</strong> above';
    }
    this.el.checkLabel.textContent = 'Check';
  }

  renderFlashStage() {
    if (!this.isFlashMode() || !this.melody) return;
    const note = this.melody.notes[0];
    const mode = this.melody.mode;
    const colorName = DEGREE_COLORS[mode]?.[note.degree]?.name || '';
    const orb = this.el.flashOrb;
    const sym = this.el.flashOrbSymbol;
    const sub = this.el.flashOrbSub;
    const isUpper = this.level.slug === 'upper-scale-flash';

    orb.classList.remove('playing', 'cadence', 'correct', 'wrong');

    if (this.submitted) {
      const ok = this.flashChoice === note.degree;
      const degText = formatDegree(note.degree, mode, note.octave, true);
      orb.classList.add(ok ? 'correct' : 'wrong');
      sym.textContent = degText;
      sub.textContent = ok
        ? `${colorName} · Correct`
        : `Was ${degText} · ${colorName}`;
      return;
    }

    if (this.playingPass === 'cadence') {
      orb.classList.add('cadence');
      sym.textContent = 'I–V–I';
      sub.textContent = 'Locking key…';
    } else if (this.playingIndex === 0) {
      orb.classList.add('playing');
      sym.textContent = '♪';
      const prompt = isUpper ? '1, 5, 6, or 7?' : 'Blend or 5th?';
      sub.textContent = this.currentRegister() === 'bass' ? `Bass · ${prompt}` : prompt;
    } else {
      sym.textContent = '?';
      sub.textContent = this.needsCadence
        ? 'Tap Play · I–V–I + note'
        : (this.currentRegister() === 'bass' ? 'Bass · Tap Play or answer' : 'Tap Play or answer');
    }
  }

  // =========================================================================
  // Exact 1-to-1 Column Geometry Between SVG Dots & Slot Pills
  // =========================================================================

  getAlignedGeometry(count) {
    const rect = this.el.contourSvg.getBoundingClientRect();
    const W = rect.width > 40 ? Math.round(rect.width) : (window.innerWidth <= 640 ? 344 : 686);
    const H = rect.height > 40
      ? Math.round(rect.height)
      : this.level.taskType === 'contour'
        ? (window.innerWidth <= 640 ? 184 : 196)
        : this.submitted
          ? (window.innerWidth <= 640 ? 112 : 124)
          : (window.innerWidth <= 640 ? 196 : 214);
    const gap = window.innerWidth <= 640 ? 3 : 5;
    const colW = (W - gap * (count - 1)) / count;
    const padY = this.isUnifiedMode() && !this.submitted ? 26 : 18;

    const xFor = (i) => i * (colW + gap) + colW / 2;
    const yForNorm = (normY) => H - padY - normY * (H - padY * 2);
    const normForY = (pxY) => {
      const clamped = Math.max(padY, Math.min(H - padY, pxY));
      return (H - padY - clamped) / (H - padY * 2);
    };

    return { W, H, gap, colW, padY, xFor, yForNorm, normForY };
  }

  getPinnedHomeHeights() {
    if (!this.isUnifiedMode()) return [];
    const raw = [];
    for (let i = 0; i < this.degreeEntries.length; i++) {
      if (this.degreeEntries[i] === 1) {
        const y = this.sketchY[i];
        if (!raw.some((prev) => Math.abs(prev - y) < 0.03)) {
          raw.push(y);
        }
      }
    }
    return raw;
  }

  // =========================================================================
  // Pointer Dragging for Tactile Contour Sculpting (L2 & L3–L8)
  // =========================================================================

  handleSvgPointerDown(e) {
    if (!this.melody || !this.isAlignedMode()) return;

    // Post-check: tap dot to hear pitch or resolve missed note to 1
    if (this.submitted) {
      const dot = e.target.closest('[data-note-idx]');
      if (dot) {
        this.handleSlotClick(Number(dot.dataset.noteIdx));
      }
      return;
    }

    const rect = this.el.contourSvg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const count = this.melody.notes.length;
    const relX = e.clientX - rect.left;
    const idx = Math.max(0, Math.min(count - 1, Math.floor((relX / rect.width) * count)));

    this.dragState = {
      pointerId: e.pointerId,
      idx,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      snapToIdx: null,
      snapHomeY: null,
      snapshot: [...this.sketchY],
    };

    try {
      this.el.contourSvg.setPointerCapture(e.pointerId);
    } catch {
      // fallback if pointer capture unavailable
    }
  }

  handleSvgPointerMove(e) {
    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;

    const dist = Math.hypot(e.clientX - this.dragState.startX, e.clientY - this.dragState.startY);
    if (!this.dragState.moved) {
      if (dist < DRAG_THRESHOLD_PX) return;
      this.dragState.moved = true;
      this.el.contourFrame.classList.add('is-dragging');
      if (this.level.taskType === 'contour') {
        this.sketchHistory.push(this.dragState.snapshot);
        if (this.sketchHistory.length > 30) this.sketchHistory.shift();
      }
    }

    const rect = this.el.contourSvg.getBoundingClientRect();
    const geom = this.getAlignedGeometry(this.melody.notes.length);
    const localY = e.clientY - rect.top;
    let normY = geom.normForY(localY);

    const idx = this.dragState.idx;
    let snapToIdx = null;
    let snapHomeY = null;

    // 1. Magnetic snap to previous neighbor (or dot 1 if dragging dot 0) for crisp "Same"
    const neighborIdx = idx > 0 ? idx - 1 : this.sketchY.length > 1 ? 1 : -1;
    if (neighborIdx !== -1 && Math.abs(normY - this.sketchY[neighborIdx]) <= SNAP_NEIGHBOR) {
      normY = this.sketchY[neighborIdx];
      snapToIdx = neighborIdx;
    } else if (this.isUnifiedMode()) {
      // 2. Magnetic snap to any already-pinned golden Home (1) horizon line
      for (let i = 0; i < this.degreeEntries.length; i++) {
        if (i !== idx && this.degreeEntries[i] === 1 && Math.abs(normY - this.sketchY[i]) <= SNAP_HOME) {
          normY = this.sketchY[i];
          snapHomeY = this.sketchY[i];
          break;
        }
      }
    }

    this.dragState.snapToIdx = snapToIdx;
    this.dragState.snapHomeY = snapHomeY;
    this.sketchY[idx] = normY;
    this.sketchTouched = true;

    if (this.level.taskType === 'contour') {
      this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
    }

    this.renderContourSvg();
    this.renderSlots();
    this.updateActionButtons();
  }

  handleSvgPointerUp(e) {
    if (!this.dragState || e.pointerId !== this.dragState.pointerId) return;
    const { idx, moved } = this.dragState;

    try {
      this.el.contourSvg.releasePointerCapture(e.pointerId);
    } catch {
      // already released
    }

    this.dragState = null;
    this.el.contourFrame.classList.remove('is-dragging');

    if (!moved) {
      // Clean tap on dot: in L2 tap dot 1 to hear starting pitch; in L3-L8 focus that slot
      if (this.level.taskType === 'contour' && idx === 0) {
        const note = this.melody.notes[0];
        const midi = degreeToMidi(this.tonicMidi, note.degree, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.7, 0.75, this.currentVoice());
      } else if (this.isUnifiedMode()) {
        this.handleSlotClick(idx);
      }
      return;
    }

    // Clear snap guide lines after lifting finger
    this.renderContourSvg();
  }

  // =========================================================================
  // Optional "Check 1" Helper (No-Drone Levels L6 & L8)
  // =========================================================================

  verifyPinnedHomes() {
    if (this.submitted || !this.isUnifiedMode()) return;

    const notes = this.melody.notes;
    const markedOnes = [];
    for (let i = 0; i < this.degreeEntries.length; i++) {
      if (this.degreeEntries[i] === 1) markedOnes.push(i);
    }

    if (markedOnes.length === 0) {
      this.showStatusToast('Mark a note as 1 first', { durationMs: 2000 });
      return;
    }

    const hasAnyTonic = notes.some((nt) => nt.degree === 1);
    if (!hasAnyTonic) {
      for (const idx of markedOnes) {
        this.degreeEntries[idx] = null;
      }
      this.cursor = markedOnes[0];
      this.renderSlots();
      this.renderContourSvg();
      this.updateActionButtons();
      this.showStatusToast('No 1s in this phrase — try Drone', { durationMs: 2600 });
      return;
    }

    let newlyVerified = 0;
    let firstVerifiedIdx = null;
    let firstWrongIdx = null;

    for (const idx of markedOnes) {
      if (notes[idx].degree === 1) {
        if (!this.verifiedHomeIndices.has(idx)) {
          this.verifiedHomeIndices.add(idx);
          newlyVerified += 1;
        }
        if (firstVerifiedIdx === null) firstVerifiedIdx = idx;
      } else {
        this.degreeEntries[idx] = null;
        if (firstWrongIdx === null) firstWrongIdx = idx;
      }
    }

    if (firstWrongIdx !== null) {
      this.cursor = firstWrongIdx;
      const wrongNote = notes[firstWrongIdx];
      const midi = degreeToMidi(this.tonicMidi, wrongNote.degree, wrongNote.octave, this.melody.mode);
      this.audio.playSingleNote(midi, 0.55, 0.68, this.currentVoice());
      this.showStatusToast(`#${firstWrongIdx + 1} isn't 1 — listen for rest`, { durationMs: 2500 });
    } else if (firstVerifiedIdx !== null) {
      const tonicNote = notes[firstVerifiedIdx];
      const midi = degreeToMidi(this.tonicMidi, 1, tonicNote.octave, this.melody.mode);
      this.audio.playSingleNote(midi, 0.65, 0.74, this.currentVoice());
      if (this.verifiedHomeIndices.has(this.cursor)) {
        this.advanceCursorToNextOpen();
      }
      const msg = newlyVerified > 0
        ? `1 ✓ confirmed at #${firstVerifiedIdx + 1}`
        : `1 ✓ locked at #${firstVerifiedIdx + 1}`;
      this.showStatusToast(msg, { tone: 'info', durationMs: 2200 });
    }

    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  // =========================================================================
  // Slot Pills & Aligned SVG Rendering
  // =========================================================================

  renderCompareRows() {
    if (!this.isUnifiedMode() || !this.submitted || !this.melody) {
      this.el.compareRows.classList.add('hidden');
      this.el.compareRows.innerHTML = '';
      return;
    }

    const notes = this.melody.notes;
    const mode = this.melody.mode;
    const maxBeats = Math.max(...notes.map((x) => x.beats || 1));
    const attemptNotes = buildUserAttemptNotes(notes, this.degreeEntries, mode);
    const hasErrors = Boolean(this.lastResult && this.lastResult.missedIndices.length > 0);

    const playingActual = this.playingPass === 'actual' && this.playingIndex >= 0;
    const playingYours = this.playingPass === 'yours' && this.playingIndex >= 0;

    this.el.compareRows.classList.remove('hidden');
    this.el.compareRows.innerHTML = '';

    const buildRow = ({ label, passKey, items, onPillClick }) => {
      const row = document.createElement('div');
      const isActivePass = (passKey === 'actual' && playingActual) || (passKey === 'yours' && playingYours);
      const isDimmed = (passKey === 'actual' && playingYours) || (passKey === 'yours' && playingActual);
      row.className = `compare-row${isActivePass ? ' is-active-pass' : ''}${isDimmed ? ' is-dimmed' : ''}`;
      row.dataset.compareRow = passKey;

      const head = document.createElement('div');
      head.className = 'compare-row-head';
      head.innerHTML = `<span class="compare-row-label">${label}</span>`;
      row.appendChild(head);

      const grid = document.createElement('div');
      grid.className = 'compare-row-grid';
      grid.style.setProperty('--slot-count', String(notes.length));

      items.forEach((item, idx) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `compare-pill ${item.toneClass}`;
        if (isActivePass && idx === this.playingIndex) {
          pill.classList.add('playing');
        }
        pill.setAttribute('aria-label', item.aria);
        const beatWidthPct = Math.round(28 + ((notes[idx].beats || 1) / maxBeats) * 52);
        pill.innerHTML = `
          <span>${item.text}</span>
          <span class="slot-beat-bar" style="width:${beatWidthPct}%"></span>
        `;
        pill.addEventListener('click', () => onPillClick(idx));
        grid.appendChild(pill);
      });

      row.appendChild(grid);
      return row;
    };

    const actualItems = notes.map((note, idx) => {
      const ok = this.degreeEntries[idx] === note.degree;
      const text = formatDegree(note.degree, mode, note.octave, true);
      return {
        text,
        toneClass: ok ? 'correct' : 'actual-missed',
        aria: `Actual note ${idx + 1}: ${text}`,
      };
    });

    this.el.compareRows.appendChild(
      buildRow({
        label: 'Actual',
        passKey: 'actual',
        items: actualItems,
        onPillClick: (idx) => this.handleSlotClick(idx),
      })
    );

    if (hasErrors) {
      const yoursItems = attemptNotes.map((att, idx) => {
        const text = att.missing ? '?' : formatDegree(att.degree, mode, att.octave, false);
        return {
          text,
          toneClass: att.isCorrect ? 'correct' : 'wrong',
          aria: `Your note ${idx + 1}: ${text}`,
        };
      });

      this.el.compareRows.appendChild(
        buildRow({
          label: 'Yours',
          passKey: 'yours',
          items: yoursItems,
          onPillClick: (idx) => {
            const att = attemptNotes[idx];
            const midi = degreeToMidi(this.tonicMidi, att.degree, att.octave, mode);
            this.audio.playSingleNote(midi, 0.7, 0.74, this.currentVoice());
          },
        })
      );
    }
  }

  renderSlots() {
    if (this.isUnifiedMode()) {
      this.el.slotsContainer.innerHTML = '';
      if (this.submitted) {
        this.renderCompareRows();
      }
      return;
    }
    const notes = this.melody.notes;
    const mode = this.melody.mode;
    const task = this.level.taskType;
    const isAligned = this.isAlignedMode();
    const maxBeats = Math.max(...notes.map((x) => x.beats || 1));

    this.el.slotsContainer.innerHTML = '';
    this.el.slotsContainer.classList.toggle('aligned-row', isAligned);
    this.el.slotsContainer.style.setProperty('--slot-count', String(notes.length));
    this.el.slotsContainer.dataset.dense = notes.length >= 8 ? 'true' : 'false';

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
        const actualLabel = formatDegree(note.degree, mode, note.octave, true);

        if (task === 'find-root') {
          const isTonic = note.degree === 1;
          const userPicked = this.selectedRootIndices.has(idx);
          if (isTonic && userPicked) {
            btn.classList.add('correct');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = '✓';
            ariaLabel = `Note ${idx + 1}: ${actualLabel}, correct`;
          } else if (isTonic && !userPicked) {
            btn.classList.add('wrong');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'missed';
            ariaLabel = `Note ${idx + 1}: ${actualLabel}, missed tonic`;
          } else if (!isTonic && userPicked) {
            btn.classList.add('wrong');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'not 1';
            ariaLabel = `Note ${idx + 1}: ${actualLabel}, not tonic`;
          } else {
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            ariaLabel = `Note ${idx + 1}: ${actualLabel}`;
          }
        } else if (task === 'contour') {
          const actualContour = computeContour(notes, mode);
          if (idx === 0) {
            btn.classList.add('anchor');
            valueHtml = `<span class="slot-value">${actualLabel}</span>`;
            subHtml = 'start';
            ariaLabel = `Note 1: ${actualLabel}`;
          } else {
            const expectedDir = actualContour[idx - 1];
            const guessedDir = this.contourEntries[idx - 1];
            const ok = guessedDir === expectedDir;
            btn.classList.add(ok ? 'correct' : 'wrong');
            valueHtml = `<span class="slot-value">${DIR_SYMBOLS[expectedDir]}</span>`;
            subHtml = ok
              ? actualLabel
              : `<span class="struck">${DIR_SYMBOLS[guessedDir] || '?'}</span><span class="actual-deg">${actualLabel}</span>`;
            ariaLabel = `Step ${idx} to ${idx + 1}: ${expectedDir}, ${ok ? 'correct' : 'missed'}`;
          }
        } else {
          const guessed = this.degreeEntries[idx];
          const ok = guessed === note.degree;
          btn.classList.add(ok ? 'correct' : 'wrong');
          valueHtml = `<span class="slot-value">${actualLabel}</span>`;
          if (!ok) {
            const guessedLabel = guessed ? formatDegree(guessed, mode) : '?';
            subHtml = `<span class="struck">${guessedLabel}</span>→<span class="actual-deg">${actualLabel}</span>`;
            ariaLabel = `Note ${idx + 1}: entered ${guessedLabel}, actual ${actualLabel}`;
          } else {
            subHtml = '✓';
            ariaLabel = `Note ${idx + 1}: ${actualLabel}, correct`;
          }
        }
      } else if (task === 'find-root') {
        const picked = this.selectedRootIndices.has(idx);
        btn.setAttribute('aria-pressed', String(picked));
        if (picked) {
          btn.classList.add('selected-root');
          valueHtml = '<span class="slot-value">1</span>';
          subHtml = 'home';
          ariaLabel = `Note ${idx + 1}: marked as 1`;
        }
      } else if (task === 'contour') {
        if (idx === 0) {
          btn.classList.add('anchor');
          valueHtml = '<span class="slot-value">●</span>';
          subHtml = 'hear';
          ariaLabel = 'Note 1: starting pitch, tap to hear';
        } else {
          const dir = this.contourEntries[idx - 1];
          valueHtml = `<span class="slot-value">${DIR_SYMBOLS[dir] || '→'}</span>`;
          subHtml = dir;
          ariaLabel = `Step ${idx} to ${idx + 1}: ${dir}`;
        }
      } else {
        // Unified Constructive Canvas (Levels 3–8)
        const entered = this.degreeEntries[idx];
        const isVerified = this.verifiedHomeIndices.has(idx);
        const isPinnedHome = entered === 1 && !isVerified;

        if (isVerified) btn.classList.add('verified-home');
        else if (isPinnedHome) btn.classList.add('pinned-home');

        if (idx === this.cursor) {
          btn.classList.add('cursor');
          btn.setAttribute('aria-current', 'step');
        }

        if (entered) {
          const enteredLabel = formatDegree(entered, mode);
          valueHtml = `<span class="slot-value">${enteredLabel}</span>`;
          subHtml = isVerified ? '1 ✓' : isPinnedHome ? 'home' : '';
          ariaLabel = isVerified
            ? `Note ${idx + 1}: verified Home 1`
            : `Note ${idx + 1}: entered ${enteredLabel}`;
        } else {
          ariaLabel = `Note ${idx + 1}: empty`;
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

  renderContourSvg() {
    const svg = this.el.contourSvg;
    const notes = this.melody.notes;
    const mode = this.melody.mode;
    const count = notes.length;

    // Level 1: simple rhythm phrasing bars (unchanged)
    if (this.level.taskType === 'find-root' && !this.submitted) {
      const W = 640;
      const H = 84;
      const padX = 28;
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.setAttribute('preserveAspectRatio', 'none');

      const totalBeats = notes.reduce((sum, nt) => sum + (nt.beats || 1), 0);
      let beatCursor = 0;
      const innerW = W - padX * 2;
      const midY = H / 2;

      let markup = `<line x1="${padX}" y1="${midY}" x2="${W - padX}" y2="${midY}" stroke="var(--border)" stroke-width="1" />`;

      notes.forEach((nt, i) => {
        const b = nt.beats || 1;
        const x = padX + (beatCursor / totalBeats) * innerW;
        const w = Math.max(14, (b / totalBeats) * innerW - 8);
        const isPlaying = i === this.playingIndex;
        const isFilled = this.selectedRootIndices.has(i);
        const barH = isPlaying ? 26 : isFilled ? 16 : 9;
        const fill = isPlaying ? 'var(--accent-fill)' : isFilled ? 'var(--text)' : 'var(--border-strong)';

        markup += `
          <rect x="${x.toFixed(1)}" y="${(midY - barH / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${barH}" rx="4.5"
                fill="${fill}" opacity="${isPlaying ? 1 : isFilled ? 0.72 : 0.4}" />
        `;
        beatCursor += b;
      });

      svg.innerHTML = markup;
      return;
    }

    // Aligned Coordinate System (L2 & L3–L8, both pre- and post-check)
    const { W, H, xFor, yForNorm } = this.getAlignedGeometry(count);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');

    // Subtle mid reference line
    const midY = H / 2;
    let markup = `
      <line x1="8" y1="${midY.toFixed(1)}" x2="${W - 8}" y2="${midY.toFixed(1)}"
            stroke="var(--border)" stroke-dasharray="2 5" stroke-width="1" opacity="0.55" />
    `;

    // Post-Check Reveal: Clean Pitch Curve (switches focus to Your line when ▶ Yours plays!)
    if (this.submitted) {
      const showingYours = this.isUnifiedMode() && this.playingPass === 'yours';
      const attemptNotes = this.isUnifiedMode()
        ? buildUserAttemptNotes(notes, this.degreeEntries, mode)
        : null;

      // 1. Faint ghost trace of user's hand-sculpted sketch when playing Actual
      if (!showingYours && this.isAlignedMode() && this.sketchTouched && this.sketchY.length === count) {
        const ghostPts = this.sketchY.map((y, i) => ({ x: xFor(i), y: yForNorm(y) }));
        const ghostD = ghostPts
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ');
        markup += `
          <path d="${ghostD}" fill="none" stroke="var(--accent-fill)" stroke-opacity="0.28"
                stroke-dasharray="4 4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
        `;
      }

      // 2. Shared vertical pitch scale covering actual (+ attempt if unified)
      const actualSemis = notes.map((nt) => noteRelativeSemitone(nt, mode));
      const attemptSemis = attemptNotes ? attemptNotes.map((nt) => noteRelativeSemitone(nt, mode)) : [];
      const allSemis = [...actualSemis, ...attemptSemis, 0];
      const minS = Math.min(...allSemis);
      const maxS = Math.max(...allSemis);
      const span = Math.max(5, maxS - minS);
      const padY = 16;
      const yForSemi = (s) => H - padY - ((s - minS) / span) * (H - padY * 2);
      const tonicY = yForSemi(0);

      markup += `
        <line x1="8" y1="${tonicY.toFixed(1)}" x2="${W - 8}" y2="${tonicY.toFixed(1)}"
              stroke="var(--accent-fill)" stroke-opacity="0.42" stroke-dasharray="4 4" stroke-width="1.3" />
      `;

      const actualPts = notes.map((nt, i) => ({
        x: xFor(i),
        y: yForSemi(actualSemis[i]),
        degree: nt.degree,
        label: formatDegree(nt.degree, mode, nt.octave, true),
        ok: this.isSlotCorrect(i),
      }));

      const actualPathD = actualPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      markup += `
        <path d="${actualPathD}" fill="none" stroke="var(--text-muted)" stroke-width="${showingYours ? 1.5 : 2.1}"
              stroke-linecap="round" stroke-linejoin="round" opacity="${showingYours ? 0.28 : 0.65}" />
      `;

      if (showingYours && attemptNotes) {
        const yoursPts = attemptNotes.map((nt, i) => ({
          x: xFor(i),
          y: yForSemi(attemptSemis[i]),
          label: formatDegree(nt.degree, mode, nt.octave, false),
          ok: nt.isCorrect,
        }));
        const yoursPathD = yoursPts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        markup += `
          <path d="${yoursPathD}" fill="none" stroke="var(--terra)" stroke-width="2.2"
                stroke-linecap="round" stroke-linejoin="round" opacity="0.82" />
        `;
        yoursPts.forEach((p, i) => {
          const isPlaying = i === this.playingIndex;
          const fill = isPlaying ? 'var(--accent-fill)' : p.ok ? 'var(--sage)' : 'var(--terra)';
          const r = isPlaying ? 9 : 6.5;
          markup += `
            <circle class="contour-dot" data-note-idx="${i}"
                    cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}"
                    fill="${fill}" stroke="var(--bg)" stroke-width="2" />
          `;
        });
      } else {
        actualPts.forEach((p, i) => {
          const isPlaying = this.playingPass === 'actual' && i === this.playingIndex;
          const fill = isPlaying ? 'var(--accent-fill)' : p.ok ? 'var(--sage)' : 'var(--terra)';
          const r = isPlaying ? 9 : p.degree === 1 ? 7.2 : 6;
          markup += `
            <circle class="contour-dot" data-note-idx="${i}" tabindex="0" role="button"
                    aria-label="Note ${i + 1}: ${p.label}"
                    cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}"
                    fill="${fill}" stroke="var(--bg)" stroke-width="2" />
          `;
        });
      }

      svg.innerHTML = markup;
      return;
    }

    // Active Draggable Contour (Levels 2–8)
    const pts = this.sketchY.map((y, i) => ({ x: xFor(i), y: yForNorm(y) }));

    // Golden dashed Home horizon lines for pinned 1s (L3–L8)
    if (this.isUnifiedMode()) {
      const homeHeights = this.getPinnedHomeHeights();
      homeHeights.forEach((hy) => {
        const py = yForNorm(hy);
        markup += `
          <line x1="8" y1="${py.toFixed(1)}" x2="${W - 8}" y2="${py.toFixed(1)}"
                stroke="var(--accent-fill)" stroke-opacity="0.65" stroke-dasharray="5 4" stroke-width="1.5" />
        `;
      });
    }

    // Magnetic snap horizontal guide while actively dragging
    if (this.dragState && this.dragState.moved) {
      if (this.dragState.snapToIdx !== null) {
        const a = pts[this.dragState.idx];
        const b = pts[this.dragState.snapToIdx];
        markup += `
          <line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}"
                stroke="var(--accent)" stroke-width="3" stroke-opacity="0.35" stroke-linecap="round" />
        `;
      } else if (this.dragState.snapHomeY !== null) {
        const py = yForNorm(this.dragState.snapHomeY);
        markup += `
          <line x1="8" y1="${py.toFixed(1)}" x2="${W - 8}" y2="${py.toFixed(1)}"
                stroke="var(--accent-fill)" stroke-opacity="0.9" stroke-width="2" />
        `;
      }
    }

    // Main sculpted contour polyline
    if (pts.length > 1) {
      const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
      markup += `
        <path d="${d}" fill="none" stroke="${this.sketchTouched ? 'var(--accent-fill)' : 'var(--border-strong)'}"
              stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
      `;
    }

    // Vertical column guide lines (very subtle) + draggable dots
    const isUnified = this.isUnifiedMode();
    const { colW } = this.getAlignedGeometry(count);
    const maxBeats = Math.max(...notes.map((x) => x.beats || 1));

    pts.forEach((p, i) => {
      const isPlaying = i === this.playingIndex;
      const isDraggingThis = Boolean(this.dragState?.moved && this.dragState.idx === i);
      const isCursor = isUnified && i === this.cursor;
      const isVerified = this.verifiedHomeIndices.has(i);
      const entered = isUnified ? this.degreeEntries[i] : null;
      const isPinnedHome = isUnified && entered === 1 && !isVerified;

      // Subtle vertical drag rails before first touch (pure visual affordance, zero prose)
      if (!this.sketchTouched && (this.level.taskType === 'contour' || isCursor)) {
        const railSpan = isUnified ? 28 : 20;
        const tipSpan = isUnified ? 24 : 16;
        markup += `
          <line x1="${p.x.toFixed(1)}" y1="${(p.y - railSpan).toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${(p.y + railSpan).toFixed(1)}"
                stroke="var(--text-faint)" stroke-opacity="0.32" stroke-width="1.4" stroke-linecap="round" />
          <path d="M ${(p.x - 3.5).toFixed(1)} ${(p.y - tipSpan).toFixed(1)} L ${p.x.toFixed(1)} ${(p.y - railSpan - 1).toFixed(1)} L ${(p.x + 3.5).toFixed(1)} ${(p.y - tipSpan).toFixed(1)}"
                fill="none" stroke="var(--text-faint)" stroke-opacity="0.45" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M ${(p.x - 3.5).toFixed(1)} ${(p.y + tipSpan).toFixed(1)} L ${p.x.toFixed(1)} ${(p.y + railSpan + 1).toFixed(1)} L ${(p.x + 3.5).toFixed(1)} ${(p.y + tipSpan).toFixed(1)}"
                fill="none" stroke="var(--text-faint)" stroke-opacity="0.45" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" />
        `;
      }

      // Unified Draggable Answer Badges (L4–L10): movable node + answer square are one and the same
      if (isUnified) {
        const bw = Math.min(38, Math.max(26, colW - 3));
        const bh = count >= 8 ? 32 : 36;
        const bx = p.x - bw / 2;
        const by = p.y - bh / 2;

        let fill = 'var(--surface-muted)';
        let stroke = 'var(--border-strong)';
        let textFill = 'var(--text-faint)';
        let strokeW = 1.6;

        if (isPlaying) {
          fill = 'var(--accent-fill)';
          stroke = 'var(--accent)';
          textFill = '#ffffff';
          strokeW = 2.2;
        } else if (isDraggingThis) {
          fill = 'var(--accent-soft)';
          stroke = 'var(--accent)';
          textFill = entered ? 'var(--accent)' : 'var(--text-muted)';
          strokeW = 2.2;
        } else if (isVerified) {
          fill = 'var(--sage-soft)';
          stroke = 'var(--sage)';
          textFill = 'var(--sage)';
          strokeW = 2;
        } else if (isPinnedHome) {
          fill = 'var(--accent-soft)';
          stroke = 'var(--accent-fill)';
          textFill = 'var(--accent)';
          strokeW = 2;
        } else if (entered) {
          fill = 'var(--surface)';
          stroke = 'var(--text)';
          textFill = 'var(--text)';
          strokeW = 1.8;
        }

        if (isCursor && !isPlaying) {
          stroke = 'var(--accent)';
          strokeW = 2.4;
          markup += `
            <rect x="${(bx - 3.5).toFixed(1)}" y="${(by - 3.5).toFixed(1)}"
                  width="${(bw + 7).toFixed(1)}" height="${(bh + 7).toFixed(1)}" rx="12"
                  fill="var(--accent-soft)" />
          `;
        }

        const label = entered ? formatDegree(entered, mode) : '';
        const fontSize = count >= 8 ? 13 : 15;
        const beatW = Math.max(8, (bw - 8) * (0.35 + ((notes[i].beats || 1) / maxBeats) * 0.65));
        const beatFill = isPlaying ? '#ffffff' : (isPinnedHome || isCursor ? 'var(--accent-fill)' : 'var(--border-strong)');
        const textMarkup = label
          ? `<text x="${p.x.toFixed(1)}" y="${(p.y + 4.5).toFixed(1)}"
                  text-anchor="middle" fill="${textFill}"
                  font-family="var(--font-mono)" font-size="${fontSize}" font-weight="750">${label}</text>`
          : '';

        markup += `
          <g class="contour-dot" data-note-idx="${i}">
            <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}"
                  width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="9.5"
                  fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />
            ${textMarkup}
            <rect x="${(p.x - beatW / 2).toFixed(1)}" y="${(by + bh - 4.5).toFixed(1)}"
                  width="${beatW.toFixed(1)}" height="2.2" rx="1.1"
                  fill="${beatFill}" opacity="${isPlaying ? 0.9 : 0.65}" />
          </g>
        `;
        return;
      }

      // Level 2 Contour Dots (kept crisp and simple above Up/Same/Down pills)
      let fill = 'var(--surface)';
      let stroke = 'var(--text-muted)';
      let r = 7;

      if (isPlaying) {
        fill = 'var(--accent-fill)';
        stroke = 'var(--bg)';
        r = 9.5;
      } else if (isDraggingThis) {
        fill = 'var(--accent-fill)';
        stroke = 'var(--bg)';
        r = 10;
      } else if (this.level.taskType === 'contour' && i === 0) {
        fill = 'var(--text)';
        stroke = 'var(--bg)';
        r = 7.5;
      } else if (this.sketchTouched) {
        fill = 'var(--text)';
        stroke = 'var(--bg)';
        r = 6.8;
      }

      if (isDraggingThis) {
        markup += `
          <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r + 6}"
                  fill="var(--accent-soft)" />
        `;
      }

      markup += `
        <circle class="contour-dot" data-note-idx="${i}"
                cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}"
                fill="${fill}" stroke="${stroke}" stroke-width="2" />
      `;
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
      this.hideResolutionStrip();
      this.renderTransport();
      this.renderFlashStage();
      if (!this.isFlashMode()) {
        this.renderSlots();
        this.renderContourSvg();
      }
      return;
    }
    this.playCurrentMelody();
  }

  playCadenceOnly() {
    if (this.droneEnabled && !this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    }
    this.needsCadence = false;
    this.playingIndex = -1;
    this.playingPass = 'cadence';
    this.renderTransport();
    this.renderFlashStage();
    this.showStatusToast('I – IV – V – I', { tone: 'info' });

    this.audio.playCadence(this.tonicMidi, this.melody.mode, {
      voice: this.currentVoice(),
      onComplete: () => {
        this.playingPass = null;
        this.hideResolutionStrip();
        this.renderTransport();
        this.renderFlashStage();
      },
    });
  }

  playCurrentMelody() {
    if (this.droneEnabled && !this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    }

    if (this.needsCadence && !this.submitted) {
      this.needsCadence = false;
      this.playingIndex = -1;
      this.playingPass = 'cadence';
      this.renderTransport();
      this.renderFlashStage();
      if (!this.isFlashMode()) {
        this.showStatusToast('I – IV – V – I', { tone: 'info' });
      }
      this.audio.playCadence(this.tonicMidi, this.melody.mode, {
        voice: this.currentVoice(),
        onComplete: () => {
          this.hideResolutionStrip();
          this.startActualMelodyPlayback();
        },
      });
      return;
    }

    this.startActualMelodyPlayback();
  }

  startActualMelodyPlayback() {
    this.playingPass = 'actual';
    this.audio.playMelody({
      notes: this.melody.notes,
      tonicMidi: this.tonicMidi,
      mode: this.melody.mode,
      bpm: this.melody.bpm || 104,
      speedMultiplier: this.isFlashMode() ? 1.0 : this.progress.settings.speed,
      voice: this.currentVoice(),
      onNoteStart: (idx) => {
        this.playingIndex = idx;
        this.renderTransport();
        this.renderFlashStage();
        if (!this.isFlashMode()) {
          this.renderSlots();
          this.renderContourSvg();
        }
      },
      onPlaybackEnd: () => {
        this.playingIndex = -1;
        this.playingPass = null;
        this.renderTransport();
        this.renderFlashStage();
        if (!this.isFlashMode()) {
          this.renderSlots();
          this.renderContourSvg();
        }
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
      voice: this.currentVoice(),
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
    this.syncSourceControls();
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
    this.syncSourceControls();
  }

  // =========================================================================
  // Tactile Slot & Degree Inputs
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
        this.audio.playSingleNote(midi, 0.7, 0.72, this.currentVoice());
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

    if (task === 'contour') {
      if (idx === 0) {
        const note = this.melody.notes[0];
        const midi = degreeToMidi(this.tonicMidi, note.degree, note.octave, this.melody.mode);
        this.audio.playSingleNote(midi, 0.7, 0.75, this.currentVoice());
      }
      return;
    }

    // Unified constructive canvas (L3–L8): tapping a verified 1 auditions tonic; tapping any other slot focuses it out-of-order
    if (this.verifiedHomeIndices.has(idx)) {
      const note = this.melody.notes[idx];
      const midi = degreeToMidi(this.tonicMidi, 1, note.octave, this.melody.mode);
      this.audio.playSingleNote(midi, 0.6, 0.72, this.currentVoice());
    }

    this.cursor = idx;
    this.renderSlots();
    this.renderContourSvg();
  }

  // Silent desktop keyboard arrow support for L2
  enterContourKey(dir) {
    if (this.submitted || this.level.taskType !== 'contour') return;
    const targetIdx = Math.min(this.sketchY.length - 1, this.cursor + 1);
    if (targetIdx < 1) return;

    this.sketchHistory.push([...this.sketchY]);
    if (this.sketchHistory.length > 30) this.sketchHistory.shift();

    const prev = this.sketchY[targetIdx - 1];
    const step = 0.14;
    if (dir === 'up') this.sketchY[targetIdx] = Math.min(0.95, prev + step);
    else if (dir === 'down') this.sketchY[targetIdx] = Math.max(0.05, prev - step);
    else this.sketchY[targetIdx] = prev;

    this.sketchTouched = true;
    this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
    if (this.cursor < this.sketchY.length - 2) this.cursor += 1;
    this.renderContourSvg();
    this.renderSlots();
    this.updateActionButtons();
  }

  enterDegree(deg) {
    if (this.submitted || !this.isUnifiedMode()) return;
    if (!this.level.allowedDegrees.includes(deg)) return;

    if (this.verifiedHomeIndices.has(this.cursor) && deg === 1) {
      this.advanceCursorToNextOpen();
      this.renderSlots();
      this.renderContourSvg();
      return;
    }

    // If overriding a previously verified 1 with a different degree, unverify it
    if (this.verifiedHomeIndices.has(this.cursor) && deg !== 1) {
      this.verifiedHomeIndices.delete(this.cursor);
    }

    this.degreeEntries[this.cursor] = deg;
    this.advanceCursorToNextOpen();
    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  advanceCursorToNextOpen() {
    const len = this.degreeEntries.length;
    for (let i = this.cursor + 1; i < len; i++) {
      if (!this.verifiedHomeIndices.has(i) && this.degreeEntries[i] === null) {
        this.cursor = i;
        return;
      }
    }
    for (let i = 0; i < len; i++) {
      if (!this.verifiedHomeIndices.has(i) && this.degreeEntries[i] === null) {
        this.cursor = i;
        return;
      }
    }
    if (this.cursor < len - 1 && !this.verifiedHomeIndices.has(this.cursor + 1)) {
      this.cursor += 1;
    }
  }

  handleUndo() {
    if (this.submitted) return;
    const task = this.level.taskType;

    if (task === 'find-root') {
      if (this.noOnesSelected) {
        this.noOnesSelected = false;
      } else {
        const arr = Array.from(this.selectedRootIndices);
        if (arr.length > 0) this.selectedRootIndices.delete(arr[arr.length - 1]);
      }
      this.renderSlots();
      this.renderContourSvg();
      this.updateActionButtons();
      return;
    }

    if (task === 'contour') {
      if (this.sketchHistory.length > 0) {
        this.sketchY = this.sketchHistory.pop();
        this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
        this.sketchTouched = this.sketchHistory.length > 0 || this.contourEntries.some((d) => d !== 'same');
      } else {
        this.sketchY.fill(0.5);
        this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
        this.sketchTouched = false;
      }
      this.renderContourSvg();
      this.renderSlots();
      this.updateActionButtons();
      return;
    }

    // Unified mode: clear degree at cursor (or previous non-verified filled slot), preserving sketchY
    if (!this.verifiedHomeIndices.has(this.cursor) && this.degreeEntries[this.cursor] !== null) {
      this.degreeEntries[this.cursor] = null;
    } else {
      for (let i = this.cursor - 1; i >= 0; i--) {
        if (!this.verifiedHomeIndices.has(i) && this.degreeEntries[i] !== null) {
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
    } else if (task === 'contour') {
      this.sketchY.fill(0.5);
      this.sketchHistory = [];
      this.sketchTouched = false;
      this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
      this.cursor = 0;
    } else {
      // Smart 2-stage Clear: first clear unverified degrees (keeping contour sketch intact),
      // then clear contour sketch if degrees are already empty
      const hasUnverifiedDegrees = this.degreeEntries.some(
        (val, idx) => val !== null && !this.verifiedHomeIndices.has(idx)
      );
      if (hasUnverifiedDegrees) {
        this.degreeEntries = this.degreeEntries.map((val, idx) => (this.verifiedHomeIndices.has(idx) ? val : null));
        this.cursor = this.degreeEntries.findIndex((val, idx) => !this.verifiedHomeIndices.has(idx) && val === null);
        if (this.cursor === -1) this.cursor = 0;
      } else {
        this.sketchY.fill(0.5);
        this.sketchTouched = false;
      }
    }

    this.renderSlots();
    this.renderContourSvg();
    this.updateActionButtons();
  }

  updateActionButtons() {
    const task = this.level.taskType;
    let canCheck = false;

    if (task === 'find-root') {
      this.el.noOnesBtn.classList.toggle('active', this.noOnesSelected);
      this.el.noOnesBtn.setAttribute('aria-pressed', String(this.noOnesSelected));
      canCheck = this.noOnesSelected || this.selectedRootIndices.size > 0;
    } else if (task === 'contour') {
      canCheck = this.sketchTouched;
    } else {
      canCheck = this.degreeEntries.every((v) => v !== null);
    }

    this.el.checkBtn.disabled = !canCheck;
  }

  // =========================================================================
  // Evaluation & Resolution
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

  hideResolutionStrip() {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.el.resolutionStrip.classList.add('hidden');
    this.el.resolutionStrip.classList.remove('info');
  }

  handleFlashAnswer(deg) {
    if (this.submitted || !this.isFlashMode() || !this.melody) return;
    if (!this.level.allowedDegrees.includes(deg)) return;

    const note = this.melody.notes[0];
    const isCorrect = deg === note.degree;
    const accuracy = isCorrect ? 1 : 0;
    const missedIndices = isCorrect ? [] : [0];

    this.flashChoice = deg;
    const wasMastered = isLevelMastered(this.progress, this.level.id);
    this.progress = recordRoundResult(this.progress, this.level.id, accuracy, {
      mode: this.melody.mode,
      register: this.currentRegister(),
      correctCount: isCorrect ? 1 : 0,
      totalCount: 1,
      testedDegrees: [note.degree],
      missedDegrees: isCorrect ? [] : [note.degree],
      confusionPairs: isCorrect ? [] : [{ expected: note.degree, entered: deg }],
      title: `${this.level.shortName} (${formatDegree(note.degree, this.melody.mode, note.octave, true)})`,
    });
    saveProgress(this.progress);

    const nowMastered = isLevelMastered(this.progress, this.level.id);
    if (!wasMastered && nowMastered && this.level.id < LEVELS.length) {
      this.newlyMasteredLevelId = this.level.id;
    }

    this.submitted = true;
    this.lastResult = {
      correctCount: isCorrect ? 1 : 0,
      totalCount: 1,
      accuracy,
      missedIndices,
      resolveCursor: 0,
    };

    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.hideResolutionStrip();

    this.el.inputZone.classList.add('hidden');
    this.el.feedbackPanel.classList.remove('hidden');
    this.el.dockLeftAnswering.classList.add('hidden');
    this.el.checkBtn.classList.add('hidden');
    this.el.nextBtn.classList.remove('hidden');

    this.renderHeader();
    this.renderMilestoneDots();
    this.renderTransport();
    this.renderFlashStage();
    this.renderFeedbackPanel();

    // Instant pedagogical audio resolution on any miss
    if (!isCorrect) {
      if (note.degree !== 1) {
        this.playNoteResolution(0);
      } else {
        this.audio.playTonicAnchor(this.tonicMidi, this.currentVoice());
        this.showStatusToast('1 · Home — melts into the drone', { tone: 'info', durationMs: 2200 });
      }
    }
  }

  handlePrimarySubmit() {
    if (this.submitted) {
      this.loadNewMelody({ autoplay: true });
      return;
    }

    const task = this.level.taskType;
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
      this.contourEntries = deriveContourFromHeights(this.sketchY, CONTOUR_EPS);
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
        confusionPairs: grade.perSlot
          .filter((slot) => !slot.isCorrect && slot.enteredDegree)
          .map((slot) => ({ expected: slot.expectedDegree, entered: slot.enteredDegree })),
        mode: this.melody.mode,
      };
    }

    const accuracy = totalCount > 0 ? correctCount / totalCount : 1;
    const wasMastered = isLevelMastered(this.progress, this.level.id);
    const melodyTitle = this.melody.isFamiliar ? this.melody.title : 'Fresh phrase';
    const finalDetails = {
      ...(roundDetails || { mode: this.melody.mode }),
      register: this.currentRegister(),
      correctCount,
      totalCount,
      title: melodyTitle,
    };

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
    this.el.contourSvg.classList.remove('draggable');

    this.el.inputZone.classList.add('hidden');
    this.el.feedbackPanel.classList.remove('hidden');
    this.el.dockLeftAnswering.classList.add('hidden');
    this.el.checkBtn.classList.add('hidden');
    this.el.nextBtn.classList.remove('hidden');
    this.el.contourFrame.classList.toggle('is-submitted', this.isUnifiedMode());

    this.renderHeader();
    this.renderMilestoneDots();
    this.renderTransport();
    this.renderSlots();
    this.renderContourSvg();
    this.renderFeedbackPanel();
  }

  renderFeedbackPanel() {
    const { correctCount, totalCount, accuracy, missedIndices } = this.lastResult;
    const isPerfect = accuracy >= 0.999;
    const isUnified = this.isUnifiedMode();

    this.el.feedbackBadge.className = `feedback-badge${isPerfect ? '' : accuracy >= 0.6 ? ' partial' : ' missed'}`;
    this.el.feedbackBadge.textContent = isPerfect ? 'Perfect' : accuracy >= 0.6 ? 'Close' : 'Missed';

    this.el.feedbackDetail.textContent = `${correctCount}/${totalCount} · ${getKeyName(this.tonicMidi, this.melody.mode)}`;

    const titlePrefix = this.melody.isFamiliar
      ? `<strong>${this.melody.title}</strong> — `
      : '';
    this.el.feedbackInsight.innerHTML = `${titlePrefix}${this.melody.insight}`;

    const showCompare = isUnified && missedIndices.length > 0;
    this.el.hearYoursBtn.classList.toggle('hidden', !showCompare);
    this.el.resolveMissedBtn.classList.toggle('hidden', missedIndices.length === 0);
    this.renderTransport();

    if (this.newlyMasteredLevelId) {
      const nextLvl = getLevelById(this.newlyMasteredLevelId + 1);
      this.el.levelUpText.textContent = `L${this.newlyMasteredLevelId} Mastered!`;
      this.el.levelUpBtn.textContent = `L${nextLvl.id}: ${nextLvl.shortName} →`;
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

    this.showStatusToast(`#${noteIndex + 1}: ${pathText}`);

    this.audio.playResolution(this.tonicMidi, note.degree, note.octave, mode, (step) => {
      if (!step) {
        this.toastTimer = setTimeout(() => this.hideResolutionStrip(), 900);
      }
    }, this.currentVoice());
  }

  // =========================================================================
  // Degree Guide Modal
  // =========================================================================

  openColorsModal() {
    this.audio.stopMelody();
    this.playingIndex = -1;
    this.playingPass = null;
    this.lastFocusedBeforeModal = document.activeElement;
    this.modalOpen = true;
    this.modalMode = (this.currentView === 'practice' ? this.melody?.mode : this.level?.mode) || 'major';
    this.modalTonicMidi = 60;
    this.modalDroneOn = this.audio.droneActive;
    this.el.colorsModal.classList.remove('hidden');
    this.renderColorsModal();
    this.el.colorsCloseBtn.focus();
  }

  closeColorsModal() {
    this.modalOpen = false;
    this.el.colorsModal.classList.add('hidden');
    if (this.currentView === 'practice' && this.droneEnabled && this.audio.droneActive) {
      this.audio.startDrone(this.tonicMidi, this.level.droneVolume);
    } else if (this.currentView !== 'practice' || !this.droneEnabled) {
      this.audio.stopDrone();
    }
    if (this.currentView === 'practice') this.renderTransport();
    if (this.lastFocusedBeforeModal && typeof this.lastFocusedBeforeModal.focus === 'function') {
      this.lastFocusedBeforeModal.focus();
    }
    this.lastFocusedBeforeModal = null;
  }

  getModalFocusableElements(modalEl) {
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
    this.el.modalKeyPill.textContent = getKeyName(this.modalTonicMidi, this.modalMode);

    const labels = DEGREE_LABELS[this.modalMode];
    const colors = DEGREE_COLORS[this.modalMode];
    const weakSummary = getWeakestDegreesSummary(this.progress, this.modalMode, 3);
    const weakDegrees = new Set(weakSummary.map((item) => item.degree));

    if (weakSummary.length > 0) {
      const list = weakSummary
        .map((w) => `${labels[w.degree]} (${Math.round(w.accuracy * 100)}%)`)
        .join(' · ');
      this.el.modalFocusBanner.textContent = `Focus: ${list}`;
      this.el.modalFocusBanner.classList.remove('hidden');
    } else {
      this.el.modalFocusBanner.classList.add('hidden');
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
        <button type="button" class="btn-subtle" data-action="play">Play</button>
        <button type="button" class="btn-subtle" data-action="resolve">${deg === 1 ? 'Home' : '→ 1'}</button>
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
  // Silent Desktop Keyboard Support
  // =========================================================================

  handleKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === 'Escape') {
      if (this.modalOpen) {
        this.closeColorsModal();
      } else if (this.currentView === 'practice' && this.audio.isPlaying) {
        this.togglePlay();
      } else if (this.currentView === 'practice') {
        this.returnToMenu();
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
        const midi = degreeToMidi(this.modalTonicMidi, Number(e.key), 0, this.modalMode);
        this.audio.playSingleNote(midi, 0.85, 0.76);
      }
      return;
    }

    if (this.currentView !== 'practice') return;

    if (e.code === 'Space') {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'BUTTON' && document.activeElement !== this.el.playBtn) return;
      e.preventDefault();
      this.togglePlay();
      return;
    }

    const key = e.key.toLowerCase();
    if (key === 'r') { e.preventDefault(); this.playCurrentMelody(); return; }
    if (key === 'c') { e.preventDefault(); this.playCadenceOnly(); return; }
    if (key === 'l') { e.preventDefault(); this.toggleLoop(); return; }
    if (key === 'd') { e.preventDefault(); this.toggleDrone(); return; }
    if (key === 't') { e.preventDefault(); this.audio.playTonicAnchor(this.tonicMidi, this.currentVoice()); return; }
    if (key === 'g') { e.preventDefault(); this.openColorsModal(); return; }

    if (e.key === 'Enter') {
      if (this.submitted) {
        const activeBtn = document.activeElement;
        if (activeBtn && activeBtn.tagName === 'BUTTON' && activeBtn !== this.el.nextBtn) return;
        e.preventDefault();
        this.loadNewMelody({ autoplay: true });
      } else if (!this.el.checkBtn.disabled) {
        e.preventDefault();
        this.handlePrimarySubmit();
      }
      return;
    }

    if (this.submitted) return;

    if (e.key === 'Backspace') { e.preventDefault(); this.handleUndo(); return; }

    const task = this.level.taskType;
    if (task === 'flash-single') {
      if (/^[1-7]$/.test(e.key) && this.level.allowedDegrees.includes(Number(e.key))) {
        e.preventDefault();
        this.handleFlashAnswer(Number(e.key));
      }
      return;
    }
    if (task === 'find-root' && key === 'n') {
      e.preventDefault();
      this.toggleNoOnes();
      return;
    }

    if (task === 'contour') {
      if (e.key === 'ArrowUp' || key === 'w') { e.preventDefault(); this.enterContourKey('up'); }
      else if (e.key === 'ArrowRight' || key === 's') { e.preventDefault(); this.enterContourKey('same'); }
      else if (e.key === 'ArrowDown' || key === 'x') { e.preventDefault(); this.enterContourKey('down'); }
      return;
    }

    if (task === 'find-root') {
      if (/^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < this.melody.notes.length) {
          e.preventDefault();
          this.handleSlotClick(idx);
        }
      }
      return;
    }

    if (/^[1-7]$/.test(e.key)) {
      e.preventDefault();
      this.enterDegree(Number(e.key));
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (this.cursor > 0) {
        this.cursor -= 1;
        this.renderSlots();
        this.renderContourSvg();
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (this.cursor < this.degreeEntries.length - 1) {
        this.cursor += 1;
        this.renderSlots();
        this.renderContourSvg();
      }
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__tonicApp = new TonicApp();
});
