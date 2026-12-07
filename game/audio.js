/**
 * PlantAudio — Procedural WebAudio synthesizer for "Ca Trực Bể Sinh Học".
 * Zero external assets. Lazy-initializes AudioContext strictly inside unlock().
 * Signal chain: (ambienceGain + sfxGain) -> masterGain -> compressor -> destination.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class PlantAudio {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._ambienceGain = null;
    this._sfxGain = null;

    this._noiseBuffer = null;
    this._ambienceSource = null;
    this._ambienceFilter = null;
    this._ambienceSubFilter = null;
    this._ambienceLfo = null;
    this._ambienceLfoGain = null;

    this._muted = false;
    this._unlocked = false;
    this._suspendTimer = null;
    this._lastAmbience = { doSet: 2.0, paused: false, alarmLevel: 0, active: false };
    this._lastValveAt = 0;
  }

  /**
   * Must be called from a user gesture (click / pointerdown / keydown).
   */
  unlock() {
    if (typeof window === 'undefined') return false;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this._ctx) {
      try {
        this._ctx = new AudioCtx();
        this._buildGraph();
      } catch {
        this._ctx = null;
        return false;
      }
    }

    this._unlocked = true;
    if (this._suspendTimer) {
      clearTimeout(this._suspendTimer);
      this._suspendTimer = null;
    }

    if (!this._muted && this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }

    if (!this._muted && this._masterGain) {
      const now = this._ctx.currentTime;
      this._masterGain.gain.cancelScheduledValues(now);
      this._masterGain.gain.setValueAtTime(this._masterGain.gain.value, now);
      this._masterGain.gain.linearRampToValueAtTime(0.85, now + 0.025);
    }

    this.updateAmbience(this._lastAmbience);
    return true;
  }

  _buildGraph() {
    const ctx = this._ctx;

    this._compressor = ctx.createDynamicsCompressor();
    this._compressor.threshold.setValueAtTime(-16, ctx.currentTime);
    this._compressor.knee.setValueAtTime(18, ctx.currentTime);
    this._compressor.ratio.setValueAtTime(6, ctx.currentTime);
    this._compressor.attack.setValueAtTime(0.004, ctx.currentTime);
    this._compressor.release.setValueAtTime(0.18, ctx.currentTime);

    this._masterGain = ctx.createGain();
    this._masterGain.gain.setValueAtTime(this._muted ? 0 : 0.85, ctx.currentTime);

    this._ambienceGain = ctx.createGain();
    this._ambienceGain.gain.setValueAtTime(0.0, ctx.currentTime);

    this._sfxGain = ctx.createGain();
    this._sfxGain.gain.setValueAtTime(0.9, ctx.currentTime);

    this._ambienceGain.connect(this._masterGain);
    this._sfxGain.connect(this._masterGain);
    this._masterGain.connect(this._compressor);
    this._compressor.connect(ctx.destination);

    // Pre-generate 3-second seamless pink/brown noise buffer for aeration & water SFX
    this._noiseBuffer = this._createPinkNoiseBuffer(ctx, 3.0);

    // Continuous aeration bubble bed
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(110, ctx.currentTime);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(620, ctx.currentTime);
    lp.Q.setValueAtTime(1.4, ctx.currentTime);

    // Subtle organic bubbling modulation on filter cutoff
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3.2, ctx.currentTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(95, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    src.connect(hp);
    hp.connect(lp);
    lp.connect(this._ambienceGain);

    src.start();
    lfo.start();

    this._ambienceSource = src;
    this._ambienceSubFilter = hp;
    this._ambienceFilter = lp;
    this._ambienceLfo = lfo;
    this._ambienceLfoGain = lfoGain;
  }

  _createPinkNoiseBuffer(ctx, seconds) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Paul Kellet pink-noise approximation blended slightly warm
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
      b6 = white * 0.115926;
      data[i] = clamp(pink, -0.95, 0.95);
    }
    // Cross-fade loop seam (last 400 samples) to prevent loop click
    const fade = Math.min(400, Math.floor(length * 0.05));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
    }
    return buffer;
  }

  isMuted() {
    return this._muted;
  }

  setMuted(muted) {
    const next = Boolean(muted);
    this._muted = next;

    if (this._suspendTimer) {
      clearTimeout(this._suspendTimer);
      this._suspendTimer = null;
    }

    if (!this._ctx || !this._masterGain) return;
    const now = this._ctx.currentTime;

    if (next) {
      this._masterGain.gain.cancelScheduledValues(now);
      this._masterGain.gain.setValueAtTime(this._masterGain.gain.value, now);
      this._masterGain.gain.linearRampToValueAtTime(0.0, now + 0.025);
      this._suspendTimer = setTimeout(() => {
        if (this._muted && this._ctx && this._ctx.state === 'running') {
          this._ctx.suspend().catch(() => {});
        }
      }, 40);
    } else {
      if (this._unlocked && this._ctx.state === 'suspended') {
        this._ctx.resume().catch(() => {});
      }
      this._masterGain.gain.cancelScheduledValues(now);
      this._masterGain.gain.setValueAtTime(this._masterGain.gain.value, now);
      this._masterGain.gain.linearRampToValueAtTime(0.85, now + 0.025);
      this.updateAmbience(this._lastAmbience);
    }
  }

  updateAmbience({ doSet = 2.0, paused = false, alarmLevel = 0, active = true } = {}) {
    this._lastAmbience = { doSet, paused, alarmLevel, active };
    if (!this._ctx || !this._ambienceGain || !this._ambienceFilter) return;
    if (this._muted || this._ctx.state !== 'running') return;

    const now = this._ctx.currentTime;
    const normDo = clamp((Number(doSet) - 0.4) / 4.6, 0, 1);
    const targetCutoff = 320 + normDo * 980 + clamp(alarmLevel, 0, 1) * 140;
    const targetLfoRate = 2.2 + normDo * 4.5;
    const targetLfoDepth = 50 + normDo * 150;

    let targetGain = 0.0;
    if (active) {
      targetGain = paused ? 0.012 : 0.032 + normDo * 0.095;
    }

    this._ambienceFilter.frequency.cancelScheduledValues(now);
    this._ambienceFilter.frequency.setValueAtTime(this._ambienceFilter.frequency.value, now);
    this._ambienceFilter.frequency.linearRampToValueAtTime(targetCutoff, now + 0.08);

    this._ambienceLfo.frequency.cancelScheduledValues(now);
    this._ambienceLfo.frequency.setValueAtTime(this._ambienceLfo.frequency.value, now);
    this._ambienceLfo.frequency.linearRampToValueAtTime(targetLfoRate, now + 0.08);

    this._ambienceLfoGain.gain.cancelScheduledValues(now);
    this._ambienceLfoGain.gain.setValueAtTime(this._ambienceLfoGain.gain.value, now);
    this._ambienceLfoGain.gain.linearRampToValueAtTime(targetLfoDepth, now + 0.08);

    this._ambienceGain.gain.cancelScheduledValues(now);
    this._ambienceGain.gain.setValueAtTime(this._ambienceGain.gain.value, now);
    this._ambienceGain.gain.linearRampToValueAtTime(targetGain, now + 0.03);
  }

  _canPlay() {
    return Boolean(this._ctx && this._unlocked && !this._muted && this._ctx.state === 'running');
  }

  _playTone({
    freq = 440,
    endFreq = null,
    type = 'sine',
    startTime = 0,
    duration = 0.14,
    gain = 0.16,
    attack = 0.015,
    release = 0.04,
  }) {
    const ctx = this._ctx;
    const t0 = ctx.currentTime + startTime;
    const tEnd = t0 + Math.max(duration, attack + release + 0.01);

    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), tEnd);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.setValueAtTime(gain, Math.max(t0 + attack, tEnd - release));
    g.gain.linearRampToValueAtTime(0.0001, tEnd);

    osc.connect(g);
    g.connect(this._sfxGain);
    osc.start(t0);
    osc.stop(tEnd + 0.01);
  }

  _playNoiseBurst({
    startTime = 0,
    duration = 0.16,
    gain = 0.18,
    filterType = 'bandpass',
    freqStart = 1200,
    freqEnd = 600,
    q = 1.6,
    attack = 0.015,
    release = 0.04,
  }) {
    const ctx = this._ctx;
    if (!this._noiseBuffer) return;
    const t0 = ctx.currentTime + startTime;
    const tEnd = t0 + Math.max(duration, attack + release + 0.01);

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, t0);
    filter.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), tEnd);
    }

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.setValueAtTime(gain, Math.max(t0 + attack, tEnd - release));
    g.gain.linearRampToValueAtTime(0.0001, tEnd);

    src.connect(filter);
    filter.connect(g);
    g.connect(this._sfxGain);

    const offset = Math.random() * 1.5;
    src.start(t0, offset);
    src.stop(tEnd + 0.015);
  }

  playValve(norm = 0.5) {
    if (!this._canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this._lastValveAt < 38) return; // gentle throttle during slider drag
    this._lastValveAt = nowMs;

    const n = clamp(Number(norm) || 0.5, 0, 1);
    const baseFreq = 260 + n * 240;

    // Crisp mechanical brass detent click
    this._playTone({
      freq: baseFreq * 1.45,
      endFreq: baseFreq * 0.72,
      type: 'triangle',
      duration: 0.055,
      gain: 0.13,
      attack: 0.005,
      release: 0.035,
    });
    this._playNoiseBurst({
      duration: 0.045,
      gain: 0.1,
      filterType: 'bandpass',
      freqStart: 1400 + n * 900,
      freqEnd: 900,
      q: 3.0,
      attack: 0.004,
      release: 0.025,
    });
  }

  playIntervention(id) {
    if (!this._canPlay()) return;
    switch (id) {
      case 'ras_chlorine':
        // Chemical dosing hiss + effervescent fizz shimmer
        this._playNoiseBurst({
          duration: 0.42,
          gain: 0.2,
          filterType: 'highpass',
          freqStart: 2200,
          freqEnd: 4200,
          q: 1.2,
          attack: 0.02,
          release: 0.14,
        });
        this._playTone({ freq: 880, endFreq: 1320, type: 'sine', duration: 0.22, gain: 0.09, attack: 0.02, release: 0.1 });
        this._playTone({ freq: 1174, endFreq: 1568, type: 'sine', startTime: 0.08, duration: 0.22, gain: 0.07, attack: 0.02, release: 0.1 });
        break;

      case 'skim_foam':
        // Sweeping mechanical scraper + foam splash whoosh
        this._playNoiseBurst({
          duration: 0.48,
          gain: 0.22,
          filterType: 'bandpass',
          freqStart: 420,
          freqEnd: 1650,
          q: 1.5,
          attack: 0.025,
          release: 0.16,
        });
        this._playTone({ freq: 340, endFreq: 520, type: 'sine', startTime: 0.06, duration: 0.11, gain: 0.09, attack: 0.015, release: 0.05 });
        this._playTone({ freq: 480, endFreq: 740, type: 'sine', startTime: 0.16, duration: 0.12, gain: 0.08, attack: 0.015, release: 0.05 });
        break;

      case 'boost_ras':
        // Centrifugal sludge pump spool-up
        this._playTone({ freq: 95, endFreq: 215, type: 'sawtooth', duration: 0.45, gain: 0.1, attack: 0.03, release: 0.15 });
        this._playTone({ freq: 142, endFreq: 320, type: 'triangle', duration: 0.45, gain: 0.12, attack: 0.03, release: 0.15 });
        this._playNoiseBurst({
          duration: 0.46,
          gain: 0.18,
          filterType: 'lowpass',
          freqStart: 280,
          freqEnd: 880,
          q: 1.1,
          attack: 0.03,
          release: 0.15,
        });
        break;

      case 'mbr_backwash':
        // Pressurized clean-water reverse jet pulse
        this._playTone({ freq: 240, endFreq: 110, type: 'triangle', duration: 0.14, gain: 0.16, attack: 0.01, release: 0.06 });
        this._playNoiseBurst({
          startTime: 0.04,
          duration: 0.52,
          gain: 0.24,
          filterType: 'bandpass',
          freqStart: 900,
          freqEnd: 2600,
          q: 1.4,
          attack: 0.02,
          release: 0.18,
        });
        this._playTone({ freq: 660, endFreq: 990, type: 'sine', startTime: 0.1, duration: 0.28, gain: 0.1, attack: 0.02, release: 0.12 });
        break;

      default:
        this.playValve(0.6);
        break;
    }
  }

  playRadio() {
    if (!this._canPlay()) return;
    // Crisp engineer walkie-talkie "bip-ksssh"
    this._playTone({ freq: 1080, type: 'sine', duration: 0.055, gain: 0.11, attack: 0.006, release: 0.018 });
    this._playTone({ freq: 1360, type: 'sine', startTime: 0.058, duration: 0.065, gain: 0.11, attack: 0.006, release: 0.02 });
    this._playNoiseBurst({
      startTime: 0.11,
      duration: 0.085,
      gain: 0.11,
      filterType: 'bandpass',
      freqStart: 2400,
      freqEnd: 1700,
      q: 2.2,
      attack: 0.008,
      release: 0.035,
    });
  }

  playMicroscope(open = true) {
    if (!this._canPlay()) return;
    if (open) {
      // Lens turret click + crisp optical focus lock
      this._playTone({ freq: 520, endFreq: 860, type: 'triangle', duration: 0.075, gain: 0.12, attack: 0.006, release: 0.03 });
      this._playTone({ freq: 1120, endFreq: 1240, type: 'sine', startTime: 0.055, duration: 0.08, gain: 0.09, attack: 0.008, release: 0.035 });
    } else {
      this._playTone({ freq: 760, endFreq: 420, type: 'triangle', duration: 0.075, gain: 0.11, attack: 0.006, release: 0.035 });
    }
  }

  playAlarm() {
    if (!this._canPlay()) return;
    // 2-pulse industrial warning tone (warm, noticeable, never piercing)
    for (let i = 0; i < 2; i++) {
      const offset = i * 0.24;
      this._playTone({
        freq: 620,
        endFreq: 540,
        type: 'triangle',
        startTime: offset,
        duration: 0.16,
        gain: 0.14,
        attack: 0.015,
        release: 0.04,
      });
      this._playTone({
        freq: 310,
        endFreq: 270,
        type: 'sine',
        startTime: offset,
        duration: 0.16,
        gain: 0.09,
        attack: 0.015,
        release: 0.04,
      });
    }
  }

  playDayPass() {
    if (!this._canPlay()) return;
    // Bright ascending major triad (C5 - E5 - G5 - C6)
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      this._playTone({
        freq,
        type: idx === notes.length - 1 ? 'sine' : 'triangle',
        startTime: idx * 0.075,
        duration: idx === notes.length - 1 ? 0.34 : 0.18,
        gain: 0.12,
        attack: 0.015,
        release: 0.11,
      });
    });
  }

  playDayFail() {
    if (!this._canPlay()) return;
    // Muted low descending compliance warning (A3 -> F3 -> D3)
    const notes = [220.0, 174.61, 146.83];
    notes.forEach((freq, idx) => {
      this._playTone({
        freq,
        type: 'triangle',
        startTime: idx * 0.11,
        duration: idx === 2 ? 0.32 : 0.16,
        gain: 0.13,
        attack: 0.015,
        release: 0.09,
      });
    });
  }

  playVictory() {
    if (!this._canPlay()) return;
    // Short celebratory plant-shift completion stinger
    const seq = [
      { freq: 523.25, t: 0.00, d: 0.14 },
      { freq: 659.25, t: 0.10, d: 0.14 },
      { freq: 783.99, t: 0.20, d: 0.16 },
      { freq: 1046.5, t: 0.32, d: 0.48 },
      { freq: 783.99, t: 0.32, d: 0.44 },
    ];
    for (const n of seq) {
      this._playTone({
        freq: n.freq,
        type: 'triangle',
        startTime: n.t,
        duration: n.d,
        gain: 0.11,
        attack: 0.015,
        release: 0.14,
      });
    }
  }

  playDefeat() {
    if (!this._canPlay()) return;
    // Restrained shift-fail power-down cadence
    const seq = [
      { freq: 293.66, t: 0.00, d: 0.20 },
      { freq: 261.63, t: 0.16, d: 0.20 },
      { freq: 220.00, t: 0.32, d: 0.24 },
      { freq: 164.81, t: 0.50, d: 0.46 },
    ];
    for (const n of seq) {
      this._playTone({
        freq: n.freq,
        type: 'triangle',
        startTime: n.t,
        duration: n.d,
        gain: 0.12,
        attack: 0.018,
        release: 0.16,
      });
    }
  }
}
