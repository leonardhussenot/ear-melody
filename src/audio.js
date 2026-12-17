import { degreeToMidi, getResolutionPath, midiToFreq } from './theory.js';

/**
 * Warm, low-fatigue Web Audio synthesizer + continuous tonic drone
 * designed specifically for extended ear training sessions.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.melodyBus = null;
    this.reverbBus = null;

    // Drone state
    this.droneNodes = null;
    this.droneActive = false;
    this.droneTonicMidi = 60;
    this.droneVolume = 0.22; // 0..0.45

    // Playback scheduling state
    this.activeTimers = [];
    this.activeVoices = new Set();
    this.isPlaying = false;
    this.loopEnabled = false;
    this.playbackGeneration = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();

      // Master dynamics for smooth, fatigue-free listening
      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 18;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.01;
      compressor.release.value = 0.2;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.85;

      this.melodyBus = this.ctx.createGain();
      this.melodyBus.gain.value = 1.0;

      // Subtle room ambience (two gentle feedback delay taps, ~12% wet)
      const wetGain = this.ctx.createGain();
      wetGain.gain.value = 0.13;

      const delayL = this.ctx.createDelay(0.5);
      delayL.delayTime.value = 0.115;
      const delayR = this.ctx.createDelay(0.5);
      delayR.delayTime.value = 0.173;

      const dampFilter = this.ctx.createBiquadFilter();
      dampFilter.type = 'lowpass';
      dampFilter.frequency.value = 1800;

      const fbGain = this.ctx.createGain();
      fbGain.gain.value = 0.22;

      this.melodyBus.connect(dampFilter);
      dampFilter.connect(delayL);
      dampFilter.connect(delayR);
      delayL.connect(fbGain);
      delayR.connect(fbGain);
      fbGain.connect(dampFilter);

      delayL.connect(wetGain);
      delayR.connect(wetGain);

      this.melodyBus.connect(compressor);
      wetGain.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    return this.ctx;
  }

  /**
   * Play a single warm felt-piano / electric-piano voice at a scheduled Web Audio time.
   */
  scheduleVoice(midi, startTime, durationSec, velocity = 0.72) {
    const ctx = this.ensureContext();
    const freq = midiToFreq(midi);

    const voiceGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    // Brighter on attack, mellows out like felt piano strings
    filter.frequency.setValueAtTime(Math.min(freq * 6.5, 4200), startTime);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(freq * 2.1, 480),
      startTime + Math.max(0.22, durationSec * 0.85)
    );
    filter.Q.value = 0.6;

    // Fundamental (sine) + warm body (triangle) + delicate 2nd partial
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(freq, startTime);

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(freq, startTime);
    osc2.detune.setValueAtTime(2.5, startTime);

    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(freq * 2, startTime);

    const g1 = ctx.createGain();
    g1.gain.value = 0.56;
    const g2 = ctx.createGain();
    g2.gain.value = 0.34;
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.14, startTime);
    g3.gain.exponentialRampToValueAtTime(0.005, startTime + Math.min(0.35, durationSec + 0.1));

    osc1.connect(g1);
    osc2.connect(g2);
    osc3.connect(g3);
    g1.connect(filter);
    g2.connect(filter);
    g3.connect(filter);
    filter.connect(voiceGain);
    voiceGain.connect(this.melodyBus);

    // Amplitude envelope
    const peak = 0.42 * velocity;
    const sustain = Math.max(0.08 * velocity, peak * 0.35);
    const release = 0.24;
    const stopTime = startTime + durationSec + release + 0.04;

    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(peak, startTime + 0.014);
    voiceGain.gain.exponentialRampToValueAtTime(sustain, startTime + Math.max(0.12, durationSec));
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc1.start(startTime);
    osc2.start(startTime);
    osc3.start(startTime);
    osc1.stop(stopTime + 0.02);
    osc2.stop(stopTime + 0.02);
    osc3.stop(stopTime + 0.02);

    const handle = { oscs: [osc1, osc2, osc3], gain: voiceGain };
    this.activeVoices.add(handle);
    osc1.onended = () => {
      this.activeVoices.delete(handle);
      try {
        voiceGain.disconnect();
      } catch {
        // already disconnected
      }
    };
  }

  /**
   * Immediately play one note for user audition/feedback.
   */
  playSingleNote(midi, durationSec = 0.65, velocity = 0.72) {
    const ctx = this.ensureContext();
    this.scheduleVoice(midi, ctx.currentTime + 0.01, durationSec, velocity);
  }

  /**
   * Play a gentle tonic reference (root + warm octave/fifth shimmer).
   */
  playTonicAnchor(tonicMidi, mode = 'major') {
    const ctx = this.ensureContext();
    const t = ctx.currentTime + 0.02;
    this.scheduleVoice(tonicMidi - 12, t, 1.15, 0.42);
    this.scheduleVoice(tonicMidi, t + 0.02, 1.1, 0.62);
    const third = mode === 'minor' ? 3 : 4;
    this.scheduleVoice(tonicMidi + third, t + 0.05, 0.95, 0.28);
    this.scheduleVoice(tonicMidi + 7, t + 0.07, 0.95, 0.3);
  }

  /**
   * Play a functional resolution from a scale degree step-by-step back to 1.
   */
  playResolution(tonicMidi, degree, octave = 0, mode = 'major', onStep = null) {
    this.stopMelody();
    const ctx = this.ensureContext();
    const path = getResolutionPath(degree, octave, mode);
    const gen = ++this.playbackGeneration;
    let offset = 0.04;

    path.forEach((step, idx) => {
      const midi = degreeToMidi(tonicMidi, step.degree, step.octave, mode);
      const isFirst = idx === 0;
      const isLast = idx === path.length - 1;
      const dur = isLast ? 0.85 : isFirst ? 0.48 : 0.34;
      const vel = isFirst ? 0.8 : isLast ? 0.72 : 0.62;

      this.scheduleVoice(midi, ctx.currentTime + offset, dur, vel);

      if (onStep) {
        const timer = setTimeout(() => {
          if (this.playbackGeneration === gen) {
            onStep(step, idx, path.length);
          }
        }, Math.max(0, offset * 1000));
        this.activeTimers.push(timer);
      }

      offset += isLast ? dur : dur * 0.92;
    });

    const endTimer = setTimeout(() => {
      if (this.playbackGeneration === gen && onStep) {
        onStep(null, -1, path.length);
      }
    }, (offset + 0.1) * 1000);
    this.activeTimers.push(endTimer);
  }

  /**
   * Play a full melody with beat timing, visual sync callbacks, and optional looping.
   */
  playMelody({
    notes,
    tonicMidi,
    mode = 'major',
    bpm = 104,
    speedMultiplier = 1.0,
    onNoteStart = null,
    onPlaybackEnd = null,
  }) {
    this.stopMelody();
    const ctx = this.ensureContext();
    const gen = ++this.playbackGeneration;
    this.isPlaying = true;

    const effectiveBpm = bpm * speedMultiplier;
    const secPerBeat = 60 / effectiveBpm;

    const schedulePass = () => {
      if (this.playbackGeneration !== gen) return;
      const baseTime = ctx.currentTime + 0.06;
      let beatCursor = 0;

      notes.forEach((note, idx) => {
        const startOffset = beatCursor * secPerBeat;
        const noteBeats = note.beats || 1;
        const durationSec = Math.max(0.18, noteBeats * secPerBeat * 0.92);
        const midi = degreeToMidi(tonicMidi, note.degree, note.octave || 0, mode);

        // Gentle phrasing accent on first note & longer landing notes
        const velocity = idx === 0 ? 0.78 : noteBeats >= 1.5 ? 0.76 : 0.68;
        this.scheduleVoice(midi, baseTime + startOffset, durationSec, velocity);

        const timer = setTimeout(() => {
          if (this.playbackGeneration === gen && onNoteStart) {
            onNoteStart(idx);
          }
        }, Math.max(0, (startOffset + 0.05) * 1000));
        this.activeTimers.push(timer);

        beatCursor += noteBeats;
      });

      const totalSec = beatCursor * secPerBeat + 0.25;
      const endTimer = setTimeout(() => {
        if (this.playbackGeneration !== gen) return;
        if (onNoteStart) onNoteStart(-1);

        if (this.loopEnabled) {
          const loopTimer = setTimeout(() => {
            if (this.playbackGeneration === gen && this.loopEnabled) {
              schedulePass();
            } else if (this.playbackGeneration === gen) {
              this.isPlaying = false;
              if (onPlaybackEnd) onPlaybackEnd();
            }
          }, 1150);
          this.activeTimers.push(loopTimer);
        } else {
          this.isPlaying = false;
          if (onPlaybackEnd) onPlaybackEnd();
        }
      }, totalSec * 1000);
      this.activeTimers.push(endTimer);
    };

    schedulePass();
  }

  /**
   * Stop any active melody playback and clear pending UI timers.
   */
  stopMelody() {
    this.playbackGeneration += 1;
    this.isPlaying = false;
    for (const t of this.activeTimers) {
      clearTimeout(t);
    }
    this.activeTimers = [];

    if (this.ctx) {
      const now = this.ctx.currentTime;
      for (const voice of this.activeVoices) {
        try {
          voice.gain.gain.cancelScheduledValues(now);
          voice.gain.gain.setTargetAtTime(0.0001, now, 0.03);
          for (const osc of voice.oscs) {
            osc.stop(now + 0.14);
          }
        } catch {
          // voice already stopped
        }
      }
      this.activeVoices.clear();
    }
  }

  setLoop(enabled) {
    this.loopEnabled = Boolean(enabled);
  }

  /**
   * Start or retune the continuous warm cello/tanpura-like tonic drone.
   */
  startDrone(tonicMidi, volume = this.droneVolume) {
    const ctx = this.ensureContext();
    this.droneTonicMidi = tonicMidi;
    this.droneVolume = volume;
    this.droneActive = true;

    // Smoothly retune existing drone if already running
    if (this.droneNodes) {
      const now = ctx.currentTime;
      const rootFreq = midiToFreq(tonicMidi - 12);
      const subFreq = midiToFreq(tonicMidi - 24);
      const fifthFreq = midiToFreq(tonicMidi - 5);

      this.droneNodes.oscMainA.frequency.setTargetAtTime(rootFreq, now, 0.08);
      this.droneNodes.oscMainB.frequency.setTargetAtTime(rootFreq, now, 0.08);
      this.droneNodes.oscSub.frequency.setTargetAtTime(subFreq, now, 0.08);
      this.droneNodes.oscFifth.frequency.setTargetAtTime(fifthFreq, now, 0.08);
      this.droneNodes.master.gain.setTargetAtTime(volume, now, 0.18);
      return;
    }

    const now = ctx.currentTime;
    const rootFreq = midiToFreq(tonicMidi - 12);
    const subFreq = midiToFreq(tonicMidi - 24);
    const fifthFreq = midiToFreq(tonicMidi - 5);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 390;
    filter.Q.value = 0.7;

    // Gentle breathing modulation on the drone filter
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.16;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 65;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const oscMainA = ctx.createOscillator();
    oscMainA.type = 'sawtooth';
    oscMainA.frequency.value = rootFreq;
    oscMainA.detune.value = -3.5;

    const oscMainB = ctx.createOscillator();
    oscMainB.type = 'triangle';
    oscMainB.frequency.value = rootFreq;
    oscMainB.detune.value = 3.5;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = subFreq;

    const oscFifth = ctx.createOscillator();
    oscFifth.type = 'sine';
    oscFifth.frequency.value = fifthFreq;

    const gA = ctx.createGain();
    gA.gain.value = 0.34;
    const gB = ctx.createGain();
    gB.gain.value = 0.38;
    const gSub = ctx.createGain();
    gSub.gain.value = 0.24;
    const gFifth = ctx.createGain();
    gFifth.gain.value = 0.12;

    const droneMaster = ctx.createGain();
    droneMaster.gain.setValueAtTime(0.0001, now);
    droneMaster.gain.linearRampToValueAtTime(volume, now + 0.55);

    oscMainA.connect(gA);
    oscMainB.connect(gB);
    oscSub.connect(gSub);
    oscFifth.connect(gFifth);

    gA.connect(filter);
    gB.connect(filter);
    gSub.connect(filter);
    gFifth.connect(filter);

    filter.connect(droneMaster);
    droneMaster.connect(this.masterGain);

    oscMainA.start(now);
    oscMainB.start(now);
    oscSub.start(now);
    oscFifth.start(now);
    lfo.start(now);

    this.droneNodes = {
      oscMainA,
      oscMainB,
      oscSub,
      oscFifth,
      lfo,
      master: droneMaster,
    };
  }

  setDroneVolume(volume) {
    this.droneVolume = volume;
    if (this.droneNodes && this.ctx && this.droneActive) {
      this.droneNodes.master.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.12);
    }
  }

  stopDrone() {
    this.droneActive = false;
    if (!this.droneNodes || !this.ctx) return;

    const nodes = this.droneNodes;
    this.droneNodes = null;

    const now = this.ctx.currentTime;
    nodes.master.gain.cancelScheduledValues(now);
    nodes.master.gain.setTargetAtTime(0.0001, now, 0.14);

    setTimeout(() => {
      try {
        nodes.oscMainA.stop();
        nodes.oscMainB.stop();
        nodes.oscSub.stop();
        nodes.oscFifth.stop();
        nodes.lfo.stop();
        nodes.master.disconnect();
      } catch {
        // already stopped
      }
    }, 600);
  }
}
