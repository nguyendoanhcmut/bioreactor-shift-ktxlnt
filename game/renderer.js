/**
 * PlantRenderer — 60fps Flat-Vector Technical Cutaway Diorama for "Ca Trực Bể Sinh Học".
 * Supports CMAS + Preanoxic + Secondary Clarifier AND Submerged MBR modes,
 * temperature-reactive atmosphere, interactive hotspots with hover/tap >= 44px,
 * and tactile particle/stamp/camera juice.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpColor(c1, c2, t) {
  const k = clamp(t, 0, 1);
  const r = Math.round(lerp(c1[0], c2[0], k));
  const g = Math.round(lerp(c1[1], c2[1], k));
  const b = Math.round(lerp(c1[2], c2[2], k));
  return `rgb(${r}, ${g}, ${b})`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export class PlantRenderer {
  constructor(canvas, onHotspotClick) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.onHotspotClick = typeof onHotspotClick === 'function' ? onHotspotClick : () => {};

    this.width = 860;
    this.height = 420;
    this.dpr = 1;

    this._rafId = null;
    this._running = false;
    this._lastTime = null;
    this._time = 0;
    this._reactionCounter = 0;
    this._lastActionId = null;
    this._reducedMotion = false;

    if (typeof window !== 'undefined' && window.matchMedia) {
      this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    // Current state snapshot
    this._payload = {
      shift: null,
      state: null,
      live: null,
      controls: { srt: 8, doSet: 2.0, ir: 0, alkDose: 0, intervention: 'none' },
      influent: { Q: 10000, bCOD: 260, TKN: 30, alkIn: 170, temp: 20, grease: 5 },
      dayProgress: 0,
      paused: false,
      selectedHotspot: null,
    };

    // Interactive hotspot hitboxes (recomputed on layout/render)
    this._hotspots = [];
    this._hoveredHotspot = null;

    // Smoothly animated visual parameters
    this._anim = {
      valveAngle: 0,
      valveTargetAngle: 0,
      lastSrt: 8,
      impellerAngle: 0,
      mixerAngle: 0,
      rakeAngle: 0,
      beaconAngle: 0,
      shakeMag: 0,
      shakeTime: 0,
      alarmFlash: 0,
      chlorinePulse: 0,
      rasBoostPulse: 0,
      skimProgress: -1, // 0..1 when active
      backwashPulse: 0,
      stamp: null, // { text, color, bg, age, duration }
    };

    // Reusable particle pools
    this._bubbles = [];
    this._anoxicBubbles = [];
    this._alkaliGrains = [];
    this._risingChunks = [];
    this._weatherDrops = [];
    this._clouds = [];
    this._splashes = [];
    this._floatingTexts = [];

    this._initPools();
    this._bindEvents();
    this.resize();
  }

  _initPools() {
    let seed = 20260407;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    this._bubbles = [];
    this._anoxicBubbles = [];
    this._alkaliGrains = [];
    this._risingChunks = [];
    this._weatherDrops = [];
    this._clouds = [];
    // Aerobic fine bubbles
    for (let i = 0; i < 95; i++) {
      const u0 = rand();
      const v0 = rand();
      this._bubbles.push({
        u: u0,
        v: v0,
        u0,
        v0,
        r: 1.4 + rand() * 2.8,
        speed: 0.25 + rand() * 0.45,
        wobble: rand() * Math.PI * 2,
        layer: i % 3,
      });
    }
    // Anoxic N2 micro-bubbles
    for (let i = 0; i < 24; i++) {
      const u0 = 0.1 + rand() * 0.8;
      const v0 = rand();
      this._anoxicBubbles.push({
        u: u0,
        v: v0,
        u0,
        v0,
        r: 1.2 + rand() * 1.8,
        speed: 0.14 + rand() * 0.22,
        phase: rand() * Math.PI * 2,
      });
    }
    // Alkali crystals dropping from hopper
    for (let i = 0; i < 26; i++) {
      const u0 = (rand() - 0.5) * 0.6;
      const v0 = rand();
      this._alkaliGrains.push({
        u: u0,
        v: v0,
        u0,
        v0,
        speed: 0.55 + rand() * 0.45,
        size: 1.8 + rand() * 1.8,
      });
    }
    // Clarifier rising sludge chunks
    for (let i = 0; i < 14; i++) {
      const u0 = 0.14 + rand() * 0.72;
      const v0 = rand();
      this._risingChunks.push({
        u: u0,
        v: v0,
        u0,
        v0,
        speed: 0.08 + rand() * 0.12,
        w: 6 + rand() * 8,
        h: 3.5 + rand() * 4.5,
        phase: rand() * Math.PI * 2,
      });
    }
    // Cold-weather snow/mist particles
    for (let i = 0; i < 42; i++) {
      const x0 = rand();
      const y0 = rand();
      this._weatherDrops.push({
        x: x0,
        y: y0,
        x0,
        y0,
        speedY: 0.06 + rand() * 0.1,
        driftX: -0.02 + rand() * 0.04,
        r: 1.2 + rand() * 2.2,
      });
    }
    // Sky clouds
    for (let i = 0; i < 4; i++) {
      const x0 = i * 0.28 + rand() * 0.12;
      this._clouds.push({
        x: x0,
        x0,
        y: 0.06 + (i % 2) * 0.07,
        scale: 0.75 + rand() * 0.5,
        speed: 0.008 + rand() * 0.007,
      });
    }
  }

  resetVisualBaseline() {
    this._lastTime = null;
    this._time = 0;
    this._anim.valveAngle = 0;
    this._anim.valveTargetAngle = 0;
    this._anim.impellerAngle = 0;
    this._anim.mixerAngle = 0;
    this._anim.rakeAngle = 0;
    this._anim.beaconAngle = 0;
    this._anim.shakeTime = 0;
    this._anim.alarmFlash = 0;
    this._anim.chlorinePulse = 0;
    this._anim.rasBoostPulse = 0;
    this._anim.backwashPulse = 0;
    this._anim.skimProgress = -1;
    this._splashes = [];
    this._floatingTexts = [];
    this._initPools();
    this._render();
  }

  recordAction(actionId) {
    this._reactionCounter += 1;
    this._lastActionId = String(actionId || '');
  }

  _bindEvents() {
    if (!this.canvas) return;

    this._onPointerMove = (e) => {
      const pt = this._clientToCanvas(e);
      const hit = this._hitTest(pt.x, pt.y);
      this._hoveredHotspot = hit ? hit.id : null;
      this.canvas.style.cursor = hit ? 'pointer' : 'default';
    };

    this._onPointerLeave = () => {
      this._hoveredHotspot = null;
      this.canvas.style.cursor = 'default';
    };

    this._onClick = (e) => {
      const pt = this._clientToCanvas(e);
      const hit = this._hitTest(pt.x, pt.y);
      if (hit) {
        this.onHotspotClick(hit.id);
      }
    };

    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerleave', this._onPointerLeave);
    this.canvas.addEventListener('click', this._onClick);
  }

  _clientToCanvas(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  _hitTest(x, y) {
    // Check in reverse order so top-most floating widgets (like microscope badge) win
    for (let i = this._hotspots.length - 1; i >= 0; i--) {
      const h = this._hotspots[i];
      if (x >= h.hx && x <= h.hx + h.hw && y >= h.hy && y <= h.hy + h.hh) {
        return h;
      }
    }
    return null;
  }

  setState(payload) {
    if (!payload || typeof payload !== 'object') return;
    this._payload = { ...this._payload, ...payload };

    const srt = Number(this._payload.controls?.srt ?? this._anim.lastSrt);
    if (Number.isFinite(srt) && Math.abs(srt - this._anim.lastSrt) > 0.05) {
      const delta = srt - this._anim.lastSrt;
      this._anim.valveTargetAngle += delta * 0.75;
      this._anim.lastSrt = srt;
    }

    if (!this._running || this._reducedMotion) {
      if (this._reducedMotion) {
        this._anim.valveAngle = this._anim.valveTargetAngle;
      }
      this._render();
    }
  }

  renderNow() {
    this._render();
  }

  getStageActors() {
    const L = this._computeLayout();
    const m = this._metrics();
    const pulseShift = (this._reactionCounter % 2) * 5;
    const yOff = Math.round((m.doSet - 0.7) * 2) + pulseShift;
    return [
      {
        id: 'aerobic-basin',
        x: Math.round(L.aer.x + L.aer.w * 0.5),
        y: Math.round(L.aer.y + 28 + yOff),
        height: Math.max(48, Math.round(L.aer.h * 0.5)),
        state: this._reactionCounter > 0 ? 'react' : 'work',
        pose: this._reactionCounter > 0 ? 'react' : 'work',
        action: this._lastActionId,
        revision: this._reactionCounter,
      },
    ];
  }

  triggerEffect(kind, data = {}) {
    this._reactionCounter += 1;
    const a = this._anim;
    switch (kind) {
      case 'valve_turn': {
        const dir = data.dir ?? 1;
        a.valveTargetAngle += dir * Math.PI * 0.85;
        if (data.text) {
          this._spawnFloatingText(data.text, data.color || '#f59e0b', data.zone || 'was_valve');
        }
        break;
      }
      case 'chlorine': {
        a.chlorinePulse = 1.0;
        this._spawnFloatingText(data.text || 'Châm Clo RAS!', data.color || '#10b981', 'aerobic');
        break;
      }
      case 'skim_foam': {
        a.skimProgress = 0.0;
        this._spawnFloatingText(data.text || 'Gạt bọt mặt!', data.color || '#38bdf8', 'aerobic');
        break;
      }
      case 'boost_ras': {
        a.rasBoostPulse = 1.0;
        this._spawnFloatingText(data.text || 'Tăng bơm RAS!', data.color || '#0ea5e9', 'clarifier');
        break;
      }
      case 'mbr_backwash': {
        a.backwashPulse = 1.0;
        this._spawnFloatingText(data.text || 'RỬA NGƯỢC MÀNG!', data.color || '#06b6d4', 'clarifier');
        break;
      }
      case 'day_pass': {
        a.stamp = {
          text: data.text || 'QCVN ĐẠT ✓',
          color: '#065f46',
          border: '#10b981',
          bg: 'rgba(236, 253, 245, 0.94)',
          age: 0,
          duration: 1.55,
        };
        if (!this._reducedMotion) {
          a.shakeMag = 3.0;
          a.shakeTime = 0.22;
        }
        break;
      }
      case 'day_fail': {
        a.stamp = {
          text: data.text || 'VƯỢT QCVN ✕',
          color: '#991b1b',
          border: '#ef4444',
          bg: 'rgba(254, 242, 242, 0.95)',
          age: 0,
          duration: 1.75,
        };
        a.alarmFlash = 1.0;
        if (!this._reducedMotion) {
          a.shakeMag = 5.5;
          a.shakeTime = 0.34;
        }
        break;
      }
      case 'alarm': {
        a.alarmFlash = 0.9;
        if (!this._reducedMotion) {
          a.shakeMag = 3.5;
          a.shakeTime = 0.26;
        }
        break;
      }
      case 'floating_text': {
        if (data.text) {
          this._spawnFloatingText(data.text, data.color || '#0f172a', data.zone || 'aerobic');
        }
        break;
      }
      default:
        break;
    }
  }

  _spawnFloatingText(text, color, zone) {
    const layout = this._computeLayout();
    const anchor = this._zoneAnchor(layout, zone);
    this._floatingTexts.push({
      text: String(text),
      color,
      x: anchor.x + (Math.random() - 0.5) * 20,
      y: anchor.y,
      age: 0,
      duration: 1.55,
    });
  }

  _zoneAnchor(L, zone) {
    switch (zone) {
      case 'anoxic':
        return { x: L.anox.x + L.anox.w * 0.5, y: L.anox.y + 18 };
      case 'blower':
        return { x: L.blower.x + L.blower.w * 0.5, y: L.blower.y };
      case 'alkali':
        return { x: L.alkali.x + L.alkali.w * 0.5, y: L.alkali.y + 10 };
      case 'clarifier':
        return { x: L.clar.x + L.clar.w * 0.5, y: L.clar.y + 18 };
      case 'was_valve':
        return { x: L.was.cx, y: L.was.cy - 18 };
      case 'ir_pipe':
        return { x: (L.anox.x + L.aer.x + L.aer.w) * 0.5, y: L.irY - 10 };
      case 'effluent':
        return { x: L.eff.x + L.eff.w * 0.5, y: L.eff.y };
      case 'microscope':
        return { x: L.micro.cx, y: L.micro.cy - 16 };
      case 'aerobic':
      default:
        return { x: L.aer.x + L.aer.w * 0.5, y: L.aer.y + 18 };
    }
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(260, Math.round(rect.width || this.canvas.clientWidth || 800));
    const cssH = Math.max(220, Math.round(rect.height || this.canvas.clientHeight || 400));
    this.dpr = Math.min(3, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    this.width = cssW;
    this.height = cssH;

    const targetW = Math.round(cssW * this.dpr);
    const targetH = Math.round(cssH * this.dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this._render();
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = null;
    this._render();
    const tick = () => {
      if (!this._running) return;
      if (this._reducedMotion) {
        this._rafId = requestAnimationFrame(tick);
        return;
      }
      const fixedDt = 1 / 60;
      this._update(fixedDt, fixedDt);
      this._render();
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    this._running = false;
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  _metrics() {
    const p = this._payload;
    const plant = p.shift?.plant || { hasAnoxic: false, mode: 'cmas', targets: { bCOD: 25, TSS: 30 } };
    const s = p.live || p.state || p.shift?.initialState || {};
    const c = p.controls || p.shift?.defaultControls || {};
    const inf = p.influent || { Q: 10000, bCOD: 260, TKN: 30, alkIn: 170, temp: 20, grease: 5 };

    const doSet = clamp(Number(c.doSet ?? 2.0), 0.4, 5.0);
    const srt = clamp(Number(c.srt ?? 8.0), 2, 20);
    const ir = plant.hasAnoxic ? clamp(Number(c.ir ?? 0), 0, 5.0) : 0;
    const alkDose = clamp(Number(c.alkDose ?? 0), 0, 200);

    const S_eff = Number(s.S_eff ?? 18);
    const TSS_eff = Number(s.TSS_eff ?? 14);
    const NH4_eff = Number(s.NH4_eff ?? 2.0);
    const NO3_eff = Number(s.NO3_eff ?? 8.0);
    const pH = Number(s.pH ?? 7.1);
    const svi = Number(s.svi ?? 110);
    const foam = Number(s.foam ?? 10);
    const rising = Number(s.rising ?? 0);
    const dN_denit = Number(s.dN_denit ?? 0);
    const sdnr = Number(s.sdnr_adj ?? 0);
    const X_aer = Number(s.X_aer ?? 2800);
    const tmp = Number(s.tmp ?? s.TMP ?? 14);
    const temp = Number(inf.temp ?? 20);
    const allCompliant = s.allCompliant !== undefined ? Boolean(s.allCompliant) : true;
    const checks = s.checks || null;

    // Determine compliance beacon state: 'ok' | 'warn' | 'fail'
    let beacon = 'ok';
    if (checks) {
      if (!allCompliant) beacon = 'fail';
      else if (svi > 140 || foam > 40 || rising > 30 || pH < 6.85 || (plant.mode === 'mbr' && tmp > 24)) {
        beacon = 'warn';
      }
    } else if (svi > 150 || foam > 55 || rising > 45 || pH < 6.8 || (plant.mode === 'mbr' && tmp > 30)) {
      beacon = 'fail';
    } else if (svi > 135 || foam > 35 || rising > 25) {
      beacon = 'warn';
    }

    return {
      plant,
      isMBR: plant.mode === 'mbr',
      hasAnoxic: Boolean(plant.hasAnoxic),
      targets: plant.targets || { bCOD: 25, TSS: 30 },
      doSet,
      srt,
      ir,
      alkDose,
      S_eff,
      TSS_eff,
      NH4_eff,
      NO3_eff,
      pH,
      svi,
      foam,
      rising,
      dN_denit,
      sdnr,
      X_aer,
      tmp,
      temp,
      inf,
      beacon,
      paused: Boolean(p.paused),
      dayProgress: clamp(Number(p.dayProgress ?? 0), 0, 1),
      selectedHotspot: p.selectedHotspot || null,
    };
  }

  _update(dt, rawDt) {
    const m = this._metrics();
    const a = this._anim;
    const speedMult = m.paused ? 0.12 : 1.0;
    const nowSec = (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
    const tClock = nowSec * speedMult;

    // Pure clock-synchronized ambient phase (guarantees 0 baseline mismatch across synced pages)
    this._time = tClock;

    // Valve smooth rotation
    a.valveAngle = lerp(a.valveAngle, a.valveTargetAngle, clamp(rawDt * 8, 0, 1));

    // Mechanical rotations derived cleanly from clock
    const doNorm = clamp((m.doSet - 0.4) / 4.6, 0.05, 1);
    a.impellerAngle = tClock * (3.5 + doNorm * 14.0);
    a.mixerAngle = m.hasAnoxic ? tClock * 4.2 : 0;
    a.rakeAngle = tClock * 0.55;
    a.beaconAngle = nowSec * (m.beacon === 'fail' ? 6.5 : m.beacon === 'warn' ? 3.2 : 1.1);

    // Decay effect pulses
    if (a.shakeTime > 0) a.shakeTime = Math.max(0, a.shakeTime - rawDt);
    if (a.alarmFlash > 0) a.alarmFlash = Math.max(0, a.alarmFlash - rawDt * 1.4);
    if (a.chlorinePulse > 0) a.chlorinePulse = Math.max(0, a.chlorinePulse - rawDt * 0.55);
    if (a.rasBoostPulse > 0) a.rasBoostPulse = Math.max(0, a.rasBoostPulse - rawDt * 0.5);
    if (a.backwashPulse > 0) a.backwashPulse = Math.max(0, a.backwashPulse - rawDt * 0.48);

    // Foam skimmer sweep progress
    if (a.skimProgress >= 0) {
      a.skimProgress += rawDt * 0.95;
      if (a.skimProgress <= 1.0) {
        this._splashes.push({
          u: a.skimProgress,
          vx: ((this._splashes.length % 5) - 2) * 14,
          vy: -45 - (this._splashes.length % 3) * 15,
          x: 0,
          y: 0,
          age: 0,
          life: 0.55,
          r: 2.5,
        });
      }
      if (a.skimProgress > 1.15) a.skimProgress = -1;
    }

    // Update splash droplets
    for (let i = this._splashes.length - 1; i >= 0; i--) {
      const sp = this._splashes[i];
      sp.age += rawDt;
      sp.x += sp.vx * rawDt;
      sp.y += sp.vy * rawDt;
      sp.vy += 180 * rawDt;
      if (sp.age >= sp.life) this._splashes.splice(i, 1);
    }

    const wrap01 = (v) => ((v % 1) + 1) % 1;

    // Update bubbles (closed-form in tClock)
    const bubSpeedMult = 0.45 + doNorm * 1.45;
    for (const b of this._bubbles) {
      b.v = wrap01(b.v0 - b.speed * bubSpeedMult * tClock);
      b.u = b.u0;
    }

    // Update anoxic N2 bubbles
    for (const b of this._anoxicBubbles) {
      b.v = wrap01(b.v0 - b.speed * tClock);
      b.u = b.u0;
    }

    // Update alkali crystals
    if (m.alkDose > 0) {
      for (const g of this._alkaliGrains) {
        g.v = wrap01(g.v0 + g.speed * tClock);
        g.u = g.u0;
      }
    }

    // Update rising sludge chunks
    for (const ch of this._risingChunks) {
      ch.v = wrap01(ch.v0 - ch.speed * tClock);
      ch.u = ch.u0;
    }

    // Update weather & clouds (closed-form in nowSec)
    for (const c of this._clouds) {
      c.x = -0.18 + wrap01((c.x0 + 0.18 + c.speed * nowSec) / 1.36) * 1.36;
    }
    if (m.temp <= 15) {
      for (const w of this._weatherDrops) {
        w.y = wrap01(w.y0 + w.speedY * nowSec);
        w.x = wrap01(w.x0 + w.driftX * nowSec);
      }
    }

    // Update floating texts
    for (let i = this._floatingTexts.length - 1; i >= 0; i--) {
      const ft = this._floatingTexts[i];
      ft.age += rawDt;
      ft.y -= 24 * rawDt;
      if (ft.age >= ft.duration) this._floatingTexts.splice(i, 1);
    }

    // Update ceremony stamp
    if (a.stamp) {
      a.stamp.age += rawDt;
      if (a.stamp.age >= a.stamp.duration) a.stamp = null;
    }
  }

  _computeLayout() {
    const w = this.width;
    const h = this.height;
    const compact = w < 680;

    const padX = compact ? 10 : Math.max(18, w * 0.032);
    const groundY = Math.round(h * (compact ? 0.79 : 0.80));
    const tankTop = Math.round(h * (compact ? 0.30 : 0.31));
    const tankH = Math.max(95, groundY - tankTop);
    const wallT = compact ? 5 : 7;
    const gap = compact ? 8 : Math.max(12, w * 0.018);

    // Reserve left for influent/blower and right for effluent/beacon
    const leftArea = compact ? Math.max(46, w * 0.115) : Math.max(82, w * 0.115);
    const rightArea = compact ? Math.max(42, w * 0.105) : Math.max(76, w * 0.105);
    const usableW = Math.max(160, w - padX * 2 - leftArea - rightArea - gap * 2);

    const anoxW = Math.round(usableW * 0.21);
    const aerW = Math.round(usableW * 0.45);
    const clarW = Math.round(usableW - anoxW - aerW);

    const anoxX = Math.round(padX + leftArea);
    const aerX = anoxX + anoxW + gap;
    const clarX = aerX + aerW + gap;

    const blowerW = compact ? Math.max(40, leftArea - 6) : Math.max(66, leftArea - 14);
    const blowerH = compact ? 52 : 66;
    const blower = {
      x: Math.round(anoxX - blowerW - (compact ? 4 : 8)),
      y: groundY - blowerH,
      w: blowerW,
      h: blowerH,
    };

    const alkaliW = compact ? 36 : 46;
    const alkaliH = compact ? 30 : 38;
    const irY = Math.max(14, tankTop - (compact ? 42 : 48));
    const alkali = {
      x: Math.round(aerX + aerW * 0.56 - alkaliW * 0.5),
      y: Math.max(irY + 10, tankTop - alkaliH - (compact ? 6 : 8)),
      w: alkaliW,
      h: alkaliH,
    };

    const rasY = Math.min(h - 20, groundY + Math.round((h - groundY) * 0.48));

    const was = {
      cx: Math.round(aerX + aerW * 0.52),
      cy: rasY,
      r: compact ? 13 : 16,
    };

    const microR = compact ? 16 : 21;
    const micro = {
      cx: Math.round(aerX + aerW - microR - (compact ? 5 : 10)),
      cy: Math.round(tankTop + microR + (compact ? 11 : 13)),
      r: microR,
    };

    const eff = {
      x: clarX + clarW + (compact ? 4 : 8),
      y: tankTop + 8,
      w: Math.max(32, w - (clarX + clarW) - padX - 4),
      h: tankH - 8,
    };

    return {
      w,
      h,
      compact,
      groundY,
      tankTop,
      tankH,
      wallT,
      gap,
      irY,
      rasY,
      anox: { x: anoxX, y: tankTop, w: anoxW, h: tankH },
      aer: { x: aerX, y: tankTop, w: aerW, h: tankH },
      clar: { x: clarX, y: tankTop, w: clarW, h: tankH },
      blower,
      alkali,
      was,
      micro,
      eff,
    };
  }

  _registerHotspot(id, x, y, w, h) {
    // Guarantee >= 44×44 CSS px touch target centered on visual rect
    const hw = Math.max(44, w);
    const hh = Math.max(44, h);
    const hx = x - (hw - w) * 0.5;
    const hy = y - (hh - h) * 0.5;
    this._hotspots.push({ id, x, y, w, h, hx, hy, hw, hh });
  }

  _isHot(id, selectedHotspot) {
    return this._hoveredHotspot === id || selectedHotspot === id;
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;

    const L = this._computeLayout();
    const m = this._metrics();
    const a = this._anim;

    this._hotspots = [];

    ctx.save();

    // Subtle restrained camera shake on alarm / day stamp
    if (a.shakeTime > 0 && !this._reducedMotion) {
      const decay = a.shakeTime / 0.34;
      const sx = (Math.random() - 0.5) * 2 * a.shakeMag * decay;
      const sy = (Math.random() - 0.5) * 2 * a.shakeMag * decay;
      ctx.translate(sx, sy);
    }

    // 1. Sky, climate atmosphere, clouds & distant plant skyline
    this._drawBackdrop(ctx, L, m);

    // 2. Ground apron & contact shadows
    this._drawGround(ctx, L);

    // 3. Piping behind/connecting tanks (Influent, IR arch, RAS loop, Effluent)
    this._drawInfluentPipe(ctx, L, m);
    this._drawIRPipe(ctx, L, m);
    this._drawInterTankPipes(ctx, L, m);
    this._drawRASPipeAndWASValve(ctx, L, m);

    // 4. Three primary process tanks
    this._drawAnoxicTank(ctx, L, m);
    this._drawAerobicTank(ctx, L, m);
    if (m.isMBR) {
      this._drawMBRTank(ctx, L, m);
    } else {
      this._drawClarifierTank(ctx, L, m);
    }

    // 5. Peripheral interactive equipment (Blower, Alkali Hopper, Effluent Beacon, Microscope Badge)
    this._drawBlower(ctx, L, m);
    this._drawAlkaliHopper(ctx, L, m);
    this._drawEffluentAndBeacon(ctx, L, m);
    this._drawMicroscopeButton(ctx, L, m);

    // 6. Cold-weather snow/mist foreground particles
    if (m.temp <= 15) {
      this._drawColdParticles(ctx, L);
    }

    // 7. Subtle day progress bar & alarm vignette
    this._drawTopHUD(ctx, L, m);

    // 8. Floating delta texts & ceremony stamp
    this._drawFloatingTexts(ctx);
    if (a.stamp) {
      this._drawStamp(ctx, L, a.stamp);
    }

    ctx.restore();
  }

  _drawBackdrop(ctx, L, m) {
    const { w, groundY } = L;
    const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);

    if (m.temp <= 15) {
      // Cold frosty winter shift
      skyGrad.addColorStop(0, '#bfd9ec');
      skyGrad.addColorStop(0.58, '#ddecf7');
      skyGrad.addColorStop(1, '#eef5fa');
    } else if (m.temp >= 24) {
      // Warm golden urban summer shift
      skyGrad.addColorStop(0, '#7cc0e8');
      skyGrad.addColorStop(0.5, '#cfe7f3');
      skyGrad.addColorStop(1, '#fef0d5');
    } else {
      // Crisp industrial 20°C daytime sky
      skyGrad.addColorStop(0, '#8ec5e8');
      skyGrad.addColorStop(0.6, '#d2e8f6');
      skyGrad.addColorStop(1, '#edf5fa');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, groundY);

    // Warm sun glow for hot shifts
    if (m.temp >= 24) {
      const sunX = w * 0.84;
      const sunY = groundY * 0.22;
      const sunGrad = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 95);
      sunGrad.addColorStop(0, 'rgba(255, 245, 195, 0.95)');
      sunGrad.addColorStop(0.35, 'rgba(253, 224, 71, 0.35)');
      sunGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = sunGrad;
      ctx.fillRect(0, 0, w, groundY);
    }

    // Slow drifting flat-vector clouds
    ctx.save();
    ctx.fillStyle = m.temp <= 15 ? 'rgba(255, 255, 255, 0.58)' : 'rgba(255, 255, 255, 0.72)';
    for (const c of this._clouds) {
      const cx = c.x * w;
      const cy = c.y * groundY + 14;
      const s = (L.compact ? 18 : 26) * c.scale;
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.6, 0, Math.PI * 2);
      ctx.arc(cx + s * 0.55, cy - s * 0.14, s * 0.72, 0, Math.PI * 2);
      ctx.arc(cx + s * 1.15, cy + s * 0.05, s * 0.52, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Distant plant control building & water tower silhouette for depth
    ctx.save();
    const silColor = m.temp <= 15 ? 'rgba(130, 158, 182, 0.28)' : 'rgba(100, 132, 158, 0.22)';
    ctx.fillStyle = silColor;
    // Control house left-center
    const b1x = w * 0.14;
    const b1w = w * 0.16;
    const b1h = groundY * 0.24;
    ctx.fillRect(b1x, groundY - b1h, b1w, b1h);
    // Clerestory roof
    ctx.fillRect(b1x + b1w * 0.15, groundY - b1h - 10, b1w * 0.7, 10);
    // Distant silos right
    const sX = w * 0.76;
    ctx.fillRect(sX, groundY - groundY * 0.34, 24, groundY * 0.34);
    ctx.beginPath();
    ctx.arc(sX + 12, groundY - groundY * 0.34, 12, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(sX + 30, groundY - groundY * 0.25, 36, groundY * 0.25);
    ctx.restore();
  }

  _drawGround(ctx, L) {
    const { w, h, groundY } = L;
    // Sub-surface cutaway earth / concrete slab
    const padGrad = ctx.createLinearGradient(0, groundY, 0, h);
    padGrad.addColorStop(0, '#cbd5e1');
    padGrad.addColorStop(0.16, '#94a3b8');
    padGrad.addColorStop(0.22, '#475569');
    padGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = padGrad;
    ctx.fillRect(0, groundY, w, h - groundY);

    // Crisp concrete top edge
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, groundY, w, 3);

    // Contact shadows beneath tanks
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    for (const t of [L.anox, L.aer, L.clar]) {
      ctx.fillRect(t.x - 4, groundY + 1, t.w + 8, 7);
    }
  }

  _drawMetallicPipe(ctx, x1, y1, x2, y2, thickness, colorBase = '#64748b', highlight = '#cbd5e1') {
    const horiz = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer dark casing
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = thickness + 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Main metallic body
    ctx.strokeStyle = colorBase;
    ctx.lineWidth = thickness;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Specular highlight stripe
    ctx.strokeStyle = highlight;
    ctx.lineWidth = Math.max(1.5, thickness * 0.26);
    ctx.beginPath();
    if (horiz) {
      ctx.moveTo(x1, y1 - thickness * 0.2);
      ctx.lineTo(x2, y2 - thickness * 0.2);
    } else {
      ctx.moveTo(x1 - thickness * 0.2, y1);
      ctx.lineTo(x2 - thickness * 0.2, y2);
    }
    ctx.stroke();
    ctx.restore();
  }

  _drawInfluentPipe(ctx, L, m) {
    const pipeY = L.tankTop + 26;
    const startX = 0;
    const endX = L.anox.x + 2;
    const thick = L.compact ? 11 : 14;

    // Shock load coloring if bCOD > 310 or TKN > 41
    const shock = m.inf.bCOD >= 310 || m.inf.TKN >= 41;
    const fluidColor = shock ? '#d97706' : '#0284c7';

    this._drawMetallicPipe(ctx, startX, pipeY, endX, pipeY, thick, '#475569', '#94a3b8');

    // Animated influent flow beads
    ctx.save();
    const len = endX - startX;
    const count = 4;
    const speed = (shock ? 48 : 30) * (m.paused ? 0.15 : 1);
    for (let i = 0; i < count; i++) {
      const px = ((this._time * speed + (i / count) * len) % len) + startX;
      ctx.beginPath();
      ctx.arc(px, pipeY, shock ? 3.2 : 2.5, 0, Math.PI * 2);
      ctx.fillStyle = fluidColor;
      ctx.fill();
    }
    ctx.restore();

    // Influent label tag
    ctx.save();
    ctx.font = `700 ${L.compact ? 8.5 : 10}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = shock ? '#b45309' : '#0f172a';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(shock ? 'VÀO (SỐC!)' : 'NƯỚC VÀO', 4, pipeY - thick * 0.65);
    ctx.restore();
  }

  _drawIRPipe(ctx, L, m) {
    const xRight = L.aer.x + L.aer.w * 0.84;
    const xLeft = L.anox.x + L.anox.w * 0.5;
    const yTop = L.irY;
    const yEntry = L.tankTop + 10;
    const thick = L.compact ? 8 : 10;
    const active = m.hasAnoxic && m.ir > 0.05;
    const hot = this._isHot('ir_pipe', m.selectedHotspot);

    // Register hotspot along the horizontal IR arch
    this._registerHotspot('ir_pipe', xLeft, yTop - 12, xRight - xLeft, 24);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Hover/selected glow
    if (hot) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.lineWidth = thick + 8;
      ctx.beginPath();
      ctx.moveTo(xRight, yEntry);
      ctx.lineTo(xRight, yTop);
      ctx.lineTo(xLeft, yTop);
      ctx.lineTo(xLeft, yEntry);
      ctx.stroke();
    }

    // Outer casing
    ctx.strokeStyle = active ? '#1e3a5f' : '#64748b';
    ctx.lineWidth = thick + 2;
    ctx.beginPath();
    ctx.moveTo(xRight, yEntry);
    ctx.lineTo(xRight, yTop);
    ctx.lineTo(xLeft, yTop);
    ctx.lineTo(xLeft, yEntry);
    ctx.stroke();

    // Metallic pipe body
    ctx.strokeStyle = active ? '#0284c7' : '#94a3b8';
    ctx.lineWidth = thick;
    ctx.stroke();

    // Highlight
    ctx.strokeStyle = active ? '#7dd3fc' : '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Animated directional flow chevrons (right -> left) when IR > 0
    if (active) {
      const span = xRight - xLeft - 16;
      const count = L.compact ? 4 : 6;
      const speed = (20 + m.ir * 22) * (m.paused ? 0.15 : 1);
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2;
      for (let i = 0; i < count; i++) {
        const offset = (this._time * speed + (i / count) * span) % span;
        const cx = xRight - 8 - offset;
        ctx.beginPath();
        ctx.moveTo(cx + 4, yTop - 3);
        ctx.lineTo(cx - 2, yTop);
        ctx.lineTo(cx + 4, yTop + 3);
        ctx.stroke();
      }
    }

    // IR Pill Badge placed on left span (above Anoxic-Aerobic gap) so it never collides with Alkali hopper
    const midX = L.anox.x + L.anox.w + L.gap * 0.5;
    const pillW = L.compact ? 60 : 84;
    const pillH = L.compact ? 16 : 19;
    roundRectPath(ctx, midX - pillW * 0.5, yTop - pillH * 0.5, pillW, pillH, 9);
    ctx.fillStyle = active ? '#0c4a6e' : '#475569';
    ctx.fill();
    ctx.strokeStyle = hot ? '#38bdf8' : active ? '#38bdf8' : '#94a3b8';
    ctx.lineWidth = hot ? 2 : 1.2;
    ctx.stroke();

    ctx.font = `700 ${L.compact ? 9 : 10.5}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.hasAnoxic ? `IR ${m.ir.toFixed(1)}×Q` : 'IR (TẮT)', midX, yTop + 0.5);
    ctx.restore();
  }

  _drawInterTankPipes(ctx, L, m) {
    const yMid = L.tankTop + L.tankH * 0.36;
    const thick = L.compact ? 10 : 12;
    // Anoxic -> Aerobic transfer pipe
    this._drawMetallicPipe(ctx, L.anox.x + L.anox.w - 2, yMid, L.aer.x + 2, yMid, thick, '#475569', '#cbd5e1');
    // Aerobic -> Clarifier/MBR transfer pipe
    this._drawMetallicPipe(ctx, L.aer.x + L.aer.w - 2, yMid, L.clar.x + 2, yMid, thick, '#475569', '#cbd5e1');
  }

  _drawRASPipeAndWASValve(ctx, L, m) {
    const xStart = L.clar.x + L.clar.w * 0.5;
    const xEnd = m.hasAnoxic ? L.anox.x + L.anox.w * 0.5 : L.aer.x + L.aer.w * 0.25;
    const yPipe = L.rasY;
    const thick = L.compact ? 9 : 11;
    const a = this._anim;

    const pipeColor = a.chlorinePulse > 0.05 ? '#059669' : a.rasBoostPulse > 0.05 ? '#0284c7' : '#57534e';
    const pipeHi = a.chlorinePulse > 0.05 ? '#6ee7b7' : a.rasBoostPulse > 0.05 ? '#7dd3fc' : '#a8a29e';

    // Vertical drop from Clarifier bottom -> horizontal RAS -> vertical rise to headworks
    this._drawMetallicPipe(ctx, xStart, L.groundY - 4, xStart, yPipe, thick, pipeColor, pipeHi);
    this._drawMetallicPipe(ctx, xStart, yPipe, xEnd, yPipe, thick, pipeColor, pipeHi);
    this._drawMetallicPipe(ctx, xEnd, yPipe, xEnd, L.groundY - 4, thick, pipeColor, pipeHi);

    // Animated RAS sludge flow pulses (right -> left)
    ctx.save();
    const span = Math.max(20, xStart - xEnd);
    const boost = 1 + a.rasBoostPulse * 2.8;
    const speed = 34 * boost * (m.paused ? 0.15 : 1);
    const count = L.compact ? 6 : 9;
    for (let i = 0; i < count; i++) {
      const px = xStart - ((this._time * speed + (i / count) * span) % span);
      ctx.beginPath();
      ctx.arc(px, yPipe, a.rasBoostPulse > 0.1 ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = a.chlorinePulse > 0.1 ? '#a7f3d0' : '#fcd34d';
      ctx.fill();
    }
    ctx.restore();

    // RAS label
    ctx.save();
    ctx.font = `700 ${L.compact ? 8.5 : 10}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#e2e8f0';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('← RAS', xEnd + 8, yPipe - thick - 2);
    ctx.restore();

    // Brass WAS (SRT) Handwheel Valve mounted on RAS line
    const { cx, cy, r } = L.was;
    const hot = this._isHot('was_valve', m.selectedHotspot);
    this._registerHotspot('was_valve', cx - r - 6, cy - r - 6, (r + 6) * 2, (r + 6) * 2);

    ctx.save();
    ctx.translate(cx, cy);

    if (hot) {
      ctx.beginPath();
      ctx.arc(0, 0, r + 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.34)';
      ctx.fill();
    }

    // Valve flange body
    ctx.fillStyle = '#334155';
    ctx.fillRect(-r * 0.9, -6, r * 1.8, 12);

    // Rotating brass handwheel
    ctx.save();
    ctx.rotate(a.valveAngle);
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r - 1, -Math.PI * 0.75, Math.PI * 0.15);
    ctx.stroke();

    // 4 spokes
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.4;
    for (let s = 0; s < 4; s++) {
      const ang = (s * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
      ctx.stroke();
    }
    // Center nut
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // WAS / SRT tag right next to wheel
    const tagX = r + 8;
    roundRectPath(ctx, tagX, -10, L.compact ? 58 : 74, 20, 6);
    ctx.fillStyle = hot ? '#78350f' : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = hot ? '#fbbf24' : '#d97706';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.font = `700 ${L.compact ? 8.5 : 10}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#fef3c7';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`SRT ${m.srt.toFixed(1)}d`, tagX + (L.compact ? 29 : 37), 0.5);

    ctx.restore();
  }

  _drawConcreteTankShell(ctx, rect, wallT, title, subtitle, hot, isCold) {
    const { x, y, w, h } = rect;

    // Steel catwalk railing along top of tank
    ctx.save();
    const railY = y - 10;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 2, railY);
    ctx.lineTo(x + w - 2, railY);
    ctx.moveTo(x + 2, railY + 5);
    ctx.lineTo(x + w - 2, railY + 5);
    const posts = Math.max(3, Math.floor(w / 38));
    for (let i = 0; i <= posts; i++) {
      const px = x + 3 + ((w - 6) * i) / posts;
      ctx.moveTo(px, railY);
      ctx.lineTo(px, y);
    }
    ctx.stroke();
    ctx.restore();

    // Hover / selection highlight outer aura
    if (hot) {
      ctx.save();
      roundRectPath(ctx, x - 4, y - 4, w + 8, h + 8, 6);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.8;
      ctx.shadowColor = 'rgba(56, 189, 248, 0.65)';
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.restore();
    }

    // 3-layer cutaway concrete walls (left, right, bottom)
    ctx.save();
    // Base concrete body
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x, y, wallT, h);
    ctx.fillRect(x + w - wallT, y, wallT, h);
    ctx.fillRect(x, y + h - wallT, w, wallT);

    // Top bevel highlight (frosty tint when cold)
    ctx.fillStyle = isCold ? '#f0f9ff' : '#e2e8f0';
    ctx.fillRect(x, y, wallT, 4);
    ctx.fillRect(x + w - wallT, y, wallT, 4);

    // Inner wall shading for cutaway depth
    ctx.fillStyle = '#334155';
    ctx.fillRect(x + wallT - 2, y + 4, 2, h - wallT - 4);
    ctx.fillRect(x + w - wallT, y + 4, 2, h - wallT - 4);
    ctx.fillRect(x + wallT, y + h - wallT, w - wallT * 2, 2);

    // Crisp outer blueprint stroke
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();

    // Tank nameplate mounted on bottom concrete plinth
    ctx.save();
    const plateH = 17;
    const plateY = y + h - plateH - 2;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(x + wallT + 2, plateY, w - wallT * 2 - 4, plateH);
    ctx.font = `700 ${w < 95 ? 8.5 : 10}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, x + w * 0.5, plateY + plateH * 0.52);

    if (subtitle) {
      const subFont = w < 95 ? 8 : 9.5;
      ctx.font = `700 ${subFont}px "JetBrains Mono", monospace`;
      const textW = ctx.measureText(subtitle).width;
      const pillW = Math.min(w - wallT * 2 - 8, Math.ceil(textW + 12));
      const pillH = w < 95 ? 14 : 16;
      const pillX = x + (w - pillW) * 0.5;
      // Positioned cleanly above bottom diffuser / scraper rake
      const pillY = plateY - pillH - (w < 95 ? 16 : 20);
      roundRectPath(ctx, pillX, pillY, pillW, pillH, 4);
      ctx.fillStyle = 'rgba(11, 20, 27, 0.78)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.fillStyle = '#e2e8f0';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(subtitle, x + w * 0.5, pillY + pillH * 0.54);
    }
    ctx.restore();
  }

  _drawAnoxicTank(ctx, L, m) {
    const r = L.anox;
    const wt = L.wallT;
    const ix = r.x + wt;
    const iy = r.y + 10;
    const iw = r.w - wt * 2;
    const ih = r.h - wt - 10;
    const hot = this._isHot('anoxic', m.selectedHotspot);

    this._registerHotspot('anoxic', r.x, r.y, r.w, r.h);

    // Interior cavity background
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ix, r.y, iw, r.h - wt);

    if (!m.hasAnoxic) {
      // Closed bypass hatch / standby cover
      ctx.save();
      ctx.fillStyle = '#334155';
      ctx.fillRect(ix, iy, iw, ih);

      // Diagonal industrial standby stripes
      ctx.beginPath();
      ctx.rect(ix, iy, iw, ih);
      ctx.clip();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 8;
      for (let d = -ih; d < iw + ih; d += 20) {
        ctx.beginPath();
        ctx.moveTo(ix + d, iy);
        ctx.lineTo(ix + d - ih, iy + ih);
        ctx.stroke();
      }

      // Bypass pipe straight through
      this._drawMetallicPipe(ctx, ix, r.y + r.h * 0.36, ix + iw, r.y + r.h * 0.36, 9, '#475569', '#94a3b8');

      // Standby badge
      const bw = Math.min(iw - 8, 76);
      roundRectPath(ctx, ix + (iw - bw) * 0.5, iy + ih * 0.52, bw, 22, 5);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = `700 ${L.compact ? 8 : 9}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BYPASS', ix + iw * 0.5, iy + ih * 0.52 + 11);
      ctx.restore();
    } else {
      // Active dark blue-teal anoxic liquid
      ctx.save();
      const liqGrad = ctx.createLinearGradient(0, iy, 0, iy + ih);
      liqGrad.addColorStop(0, '#164e63');
      liqGrad.addColorStop(0.55, '#134e4a');
      liqGrad.addColorStop(1, '#0f2f38');
      ctx.fillStyle = liqGrad;
      ctx.fillRect(ix, iy, iw, ih);

      // Gentle swirling current ribbons
      ctx.strokeStyle = 'rgba(94, 234, 212, 0.22)';
      ctx.lineWidth = 1.6;
      const mx = ix + iw * 0.5;
      const my = iy + ih * 0.6;
      for (let k = 0; k < 2; k++) {
        const phase = this._time * 1.4 + k * Math.PI;
        ctx.beginPath();
        ctx.ellipse(mx, my, iw * 0.34, ih * 0.18, 0, phase, phase + Math.PI * 1.15);
        ctx.stroke();
      }

      // Vertical submersible mixer shaft + spinning blades
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(mx, r.y - 2);
      ctx.lineTo(mx, my);
      ctx.stroke();

      // Motor cap on top
      ctx.fillStyle = '#334155';
      ctx.fillRect(mx - 7, r.y - 6, 14, 7);

      // Spinning propeller blades
      const bladeW = Math.min(20, iw * 0.28) * Math.abs(Math.cos(this._anim.mixerAngle));
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.ellipse(mx - bladeW * 0.65, my, Math.max(2.5, bladeW * 0.65), 4, -0.2, 0, Math.PI * 2);
      ctx.ellipse(mx + bladeW * 0.65, my, Math.max(2.5, bladeW * 0.65), 4, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      // Rising N2 micro-bubbles when denitrification is active (dN_denit > 1)
      if (m.dN_denit > 1) {
        const n2Frac = clamp(m.dN_denit / 22, 0.25, 1);
        const maxIdx = Math.round(this._anoxicBubbles.length * n2Frac);
        ctx.fillStyle = 'rgba(204, 251, 241, 0.72)';
        for (let i = 0; i < maxIdx; i++) {
          const b = this._anoxicBubbles[i];
          const bx = ix + b.u * iw + Math.sin(this._time * 3 + b.phase) * 2.5;
          const by = iy + b.v * (ih - 22);
          ctx.beginPath();
          ctx.arc(bx, by, b.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Top SCADA badge: SDNR & dN
      const badgeW = Math.min(iw - 6, 74);
      roundRectPath(ctx, ix + (iw - badgeW) * 0.5, iy + 5, badgeW, 20, 4);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fill();
      ctx.font = `700 ${L.compact ? 8 : 9.5}px "JetBrains Mono", monospace`;
      ctx.fillStyle = '#5eead4';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`ΔN ${m.dN_denit.toFixed(0)} mg/L`, ix + iw * 0.5, iy + 15.5);
      ctx.restore();
    }

    this._drawConcreteTankShell(
      ctx,
      r,
      wt,
      L.compact ? 'THIẾU KHÍ' : 'NGĂN THIẾU KHÍ',
      m.hasAnoxic ? `SDNR ${m.sdnr.toFixed(2)}` : '',
      hot,
      m.temp <= 15
    );
  }

  _drawAerobicTank(ctx, L, m) {
    const r = L.aer;
    const wt = L.wallT;
    const ix = r.x + wt;
    const iy = r.y + 12;
    const iw = r.w - wt * 2;
    const ih = r.h - wt - 12;
    const hot = this._isHot('aerobic', m.selectedHotspot);

    this._registerHotspot('aerobic', r.x, r.y, r.w, r.h);

    // Tank cavity
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ix, r.y, iw, r.h - wt);

    // Water color shifts smoothly from turbid brown (high bCOD) to clean teal (low bCOD)
    const cleanT = clamp(1 - (m.S_eff - 8) / 45, 0, 1);
    const topCol = lerpColor([134, 108, 72], [20, 168, 178], cleanT);
    const botCol = lerpColor([88, 68, 44], [14, 102, 126], cleanT);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, iy - 6, iw, ih + 6);
    ctx.clip();

    // Animated wavy water surface driven by DO aeration intensity
    const doNorm = clamp((m.doSet - 0.4) / 4.6, 0.05, 1);
    const waveAmp = 1.5 + doNorm * 4.2;
    const waterGrad = ctx.createLinearGradient(0, iy, 0, iy + ih);
    waterGrad.addColorStop(0, topCol);
    waterGrad.addColorStop(1, botCol);

    ctx.beginPath();
    ctx.moveTo(ix, iy + ih);
    ctx.lineTo(ix, iy);
    const segs = 18;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const wx = ix + u * iw;
      const wy =
        iy +
        Math.sin(u * Math.PI * 5 + this._time * (3.5 + doNorm * 4.5)) * waveAmp +
        Math.cos(u * Math.PI * 9 - this._time * 2.8) * (waveAmp * 0.4);
      ctx.lineTo(wx, wy);
    }
    ctx.lineTo(ix + iw, iy + ih);
    ctx.closePath();
    ctx.fillStyle = waterGrad;
    ctx.fill();

    // Chlorine RAS pulse wave overlay (emerald glow)
    if (this._anim.chlorinePulse > 0.02) {
      const p = this._anim.chlorinePulse;
      ctx.fillStyle = `rgba(16, 185, 129, ${p * 0.32})`;
      ctx.fillRect(ix, iy, iw, ih);
    }

    // Bottom fine-bubble diffuser manifold & discs
    const diffY = iy + ih - 22;
    ctx.fillStyle = '#334155';
    ctx.fillRect(ix + 10, diffY, iw - 20, 5);
    const discCount = L.compact ? 4 : 6;
    for (let d = 0; d < discCount; d++) {
      const dx = ix + 16 + ((iw - 32) * d) / Math.max(1, discCount - 1);
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(dx - 8, diffY - 3, 16, 4);
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(dx - 6, diffY - 4, 12, 1.5);
    }

    // Multi-layer rising aeration bubbles reacting instantly to controls.doSet
    const activeBubbles = Math.round(lerp(14, this._bubbles.length, doNorm));
    for (let i = 0; i < activeBubbles; i++) {
      const b = this._bubbles[i];
      const bx = ix + b.u * iw + Math.sin(this._time * 4.5 + b.wobble) * (2 + b.layer);
      const by = iy + 6 + b.v * (diffY - iy - 10);
      const alpha = b.layer === 0 ? 0.72 : b.layer === 1 ? 0.48 : 0.3;
      ctx.beginPath();
      ctx.arc(bx, by, b.r * (0.75 + doNorm * 0.35), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(224, 247, 255, ${alpha})`;
      ctx.fill();
    }

    // Dissolving white alkali crystals falling from hopper when alkDose > 0
    if (m.alkDose > 0) {
      const dropX = L.alkali.x + L.alkali.w * 0.5;
      const density = clamp(m.alkDose / 120, 0.25, 1);
      const maxG = Math.round(this._alkaliGrains.length * density);
      for (let i = 0; i < maxG; i++) {
        const g = this._alkaliGrains[i];
        const gx = dropX + g.u * 20;
        const gy = iy - 4 + g.v * (ih * 0.55);
        const alpha = (1 - g.v) * 0.92;
        ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.fillRect(gx, gy, g.size, g.size);
      }
    }

    // Nocardioform brown-cream foam blanket when foam > 20%
    if (m.foam > 20) {
      const foamT = clamp((m.foam - 20) / 80, 0, 1);
      const foamH = lerp(6, 20, foamT);
      const skimCut = this._anim.skimProgress >= 0 ? this._anim.skimProgress : 0;
      const startX = ix + skimCut * iw;
      const count = Math.max(8, Math.floor(iw / 12));
      for (let f = 0; f < count; f++) {
        const fx = ix + (f / (count - 1)) * iw;
        if (fx < startX) continue;
        const fy = iy + Math.sin(f * 1.7 + this._time * 2.2) * 2.2;
        const fr = (6 + (f % 3) * 3) * (0.7 + foamT * 0.6);
        ctx.beginPath();
        ctx.arc(fx, fy, fr, 0, Math.PI * 2);
        ctx.fillStyle = f % 2 === 0 ? '#d6c3a5' : '#bfa37a';
        ctx.fill();
        ctx.strokeStyle = 'rgba(120, 88, 46, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      // Foam thickness accent bar
      if (foamH > 12 && skimCut < 0.9) {
        ctx.fillStyle = 'rgba(180, 145, 98, 0.35)';
        ctx.fillRect(startX, iy, iw - (startX - ix), foamH * 0.45);
      }
    }

    // Animated foam scraper bar during 'skim_foam'
    if (this._anim.skimProgress >= 0 && this._anim.skimProgress <= 1.05) {
      const sx = ix + this._anim.skimProgress * iw;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(sx - 3, iy - 8, 6, 26);
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(sx - 4, iy - 10, 8, 5);
    }

    // Splash droplets from foam skimmer
    for (const sp of this._splashes) {
      const sx = ix + sp.u * iw + sp.x;
      const sy = iy + sp.y;
      ctx.beginPath();
      ctx.arc(sx, sy, sp.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(224, 242, 254, ${1 - sp.age / sp.life})`;
      ctx.fill();
    }

    // Mounted pH probe on left inner wall (flashes red if pH < 6.8)
    const phLow = m.pH < 6.8;
    const probeX = ix + 10;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(probeX, iy - 4);
    ctx.lineTo(probeX, iy + 36);
    ctx.stroke();
    const phPulse = phLow ? 0.55 + 0.45 * Math.sin(this._time * 10) : 1;
    ctx.beginPath();
    ctx.arc(probeX, iy + 36, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = phLow ? `rgba(239, 68, 68, ${phPulse})` : '#10b981';
    ctx.fill();

    // Live SCADA readout strip inside Aerobic Tank — guaranteed never to collide with Soi Bùn badge
    const scadaLeft = ix + 16;
    const microLeftEdge = L.micro.cx - L.micro.r - 6;
    const maxScadaW = Math.max(54, microLeftEdge - scadaLeft);
    const scadaW = Math.min(maxScadaW, L.compact ? 94 : 146);
    const twoLine = scadaW < 82;
    const scadaH = twoLine ? 26 : 21;
    roundRectPath(ctx, scadaLeft, iy + 7, scadaW, scadaH, 5);
    ctx.fillStyle = 'rgba(11, 20, 27, 0.82)';
    ctx.fill();
    ctx.strokeStyle = phLow ? '#ef4444' : 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = phLow ? 1.6 : 1;
    ctx.stroke();
    ctx.fillStyle = phLow ? '#fca5a5' : '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (twoLine) {
      ctx.font = '700 8px "JetBrains Mono", monospace';
      ctx.fillText(`DO ${m.doSet.toFixed(1)}`, scadaLeft + scadaW * 0.5, iy + 14);
      ctx.fillText(`pH ${m.pH.toFixed(1)}`, scadaLeft + scadaW * 0.5, iy + 25);
    } else {
      ctx.font = `700 ${L.compact ? 8.2 : 10}px "JetBrains Mono", monospace`;
      ctx.fillText(`DO ${m.doSet.toFixed(1)} · pH ${m.pH.toFixed(1)}`, scadaLeft + scadaW * 0.5, iy + 18);
    }

    ctx.restore();

    this._drawConcreteTankShell(
      ctx,
      r,
      wt,
      L.compact ? 'BỂ HIẾU KHÍ' : 'BỂ HIẾU KHÍ (CMAS)',
      `MLVSS ${Math.round(m.X_aer)} mg/L`,
      hot,
      m.temp <= 15
    );
  }

  _drawClarifierTank(ctx, L, m) {
    const r = L.clar;
    const wt = L.wallT;
    const ix = r.x + wt;
    const iy = r.y + 10;
    const iw = r.w - wt * 2;
    const ih = r.h - wt - 10;
    const hot = this._isHot('clarifier', m.selectedHotspot);

    this._registerHotspot('clarifier', r.x, r.y, r.w, r.h);

    // Tank cavity
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ix, r.y, iw, r.h - wt);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, iy, iw, ih);
    ctx.clip();

    // Clarified supernatant water
    const tssOver = m.TSS_eff > (m.targets.TSS ?? 30);
    const waterGrad = ctx.createLinearGradient(0, iy, 0, iy + ih);
    waterGrad.addColorStop(0, tssOver ? '#9ca37c' : '#67c6d8');
    waterGrad.addColorStop(0.65, tssOver ? '#7a7d56' : '#3594ad');
    waterGrad.addColorStop(1, '#3b3326');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(ix, iy, iw, ih);

    // Hopper conical concrete slopes at bottom
    const coneH = Math.min(28, ih * 0.25);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.moveTo(ix, iy + ih - coneH);
    ctx.lineTo(ix + iw * 0.34, iy + ih);
    ctx.lineTo(ix, iy + ih);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(ix + iw, iy + ih - coneH);
    ctx.lineTo(ix + iw * 0.66, iy + ih);
    ctx.lineTo(ix + iw, iy + ih);
    ctx.closePath();
    ctx.fill();

    // Dynamic settled sludge blanket — rises toward weir when SVI > 150!
    const sviNorm = clamp((m.svi - 85) / 145, 0.08, 0.92);
    const blanketH = ih * lerp(0.18, 0.82, sviNorm);
    const blanketY = iy + ih - blanketH;

    const sludgeGrad = ctx.createLinearGradient(0, blanketY, 0, iy + ih);
    sludgeGrad.addColorStop(0, m.svi > 150 ? 'rgba(120, 88, 48, 0.82)' : 'rgba(92, 68, 38, 0.88)');
    sludgeGrad.addColorStop(1, 'rgba(54, 38, 22, 0.96)');
    ctx.beginPath();
    ctx.moveTo(ix, iy + ih);
    ctx.lineTo(ix, blanketY);
    for (let s = 0; s <= 10; s++) {
      const u = s / 10;
      const sx = ix + u * iw;
      const sy = blanketY + Math.sin(u * Math.PI * 3 + this._time * 1.4) * (m.svi > 150 ? 4.5 : 2.2);
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(ix + iw, iy + ih);
    ctx.closePath();
    ctx.fillStyle = sludgeGrad;
    ctx.fill();

    // Rising sludge black chunks + N2 bubbles when rising > 30%
    if (m.rising > 30) {
      const rFrac = clamp((m.rising - 30) / 70, 0.2, 1);
      const maxCh = Math.round(this._risingChunks.length * rFrac);
      for (let i = 0; i < maxCh; i++) {
        const ch = this._risingChunks[i];
        const cx = ix + ch.u * iw + Math.sin(this._time * 2 + ch.phase) * 3;
        const cy = iy + 8 + ch.v * (ih - 24);
        // Dark buoyant sludge clump
        ctx.fillStyle = '#292118';
        ctx.beginPath();
        ctx.ellipse(cx, cy, ch.w * 0.5, ch.h * 0.5, 0, 0, Math.PI * 2);
        ctx.fill();
        // Attached N2 gas bubble lifting it
        ctx.beginPath();
        ctx.arc(cx + ch.w * 0.25, cy - ch.h * 0.4, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = '#e0f2fe';
        ctx.fill();
      }
    }

    // Center feedwell & slowly rotating sludge scraper bridge
    const cx = ix + iw * 0.5;
    ctx.fillStyle = '#334155';
    ctx.fillRect(cx - 8, iy, 16, ih * 0.34);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, iy);
    ctx.lineTo(cx, iy + ih - 10);
    ctx.stroke();

    // Scraper rake arm sweeping bottom
    const rakeSpan = iw * 0.4 * Math.sin(this._anim.rakeAngle);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(cx - rakeSpan, iy + ih - 14);
    ctx.lineTo(cx + rakeSpan, iy + ih - 14);
    ctx.stroke();

    // Effluent overflow weir notch on top-right
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(ix + iw - 8, iy + 2, 8, 12);

    // Washout brown floc particles spilling over weir when TSS > target!
    if (tssOver) {
      ctx.fillStyle = '#78350f';
      for (let k = 0; k < 6; k++) {
        const t = (this._time * 1.8 + k * 0.17) % 1;
        const fx = ix + iw * 0.65 + t * (iw * 0.35);
        const fy = iy + 6 + Math.sin(t * 8 + k) * 3;
        ctx.beginPath();
        ctx.arc(fx, fy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // SVI SCADA badge
    const sviBad = m.svi > 150;
    const bw = Math.min(iw - 8, 86);
    roundRectPath(ctx, ix + (iw - bw) * 0.5, iy + 6, bw, 20, 4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fill();
    ctx.strokeStyle = sviBad ? '#ef4444' : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = sviBad ? 1.5 : 1;
    ctx.stroke();
    ctx.font = `700 ${L.compact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
    ctx.fillStyle = sviBad ? '#fca5a5' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`SVI ${Math.round(m.svi)}`, ix + iw * 0.5, iy + 16.5);

    ctx.restore();

    this._drawConcreteTankShell(
      ctx,
      r,
      wt,
      L.compact ? 'LẮNG II' : 'BỂ LẮNG THỨ CẤP',
      `TSS ${m.TSS_eff.toFixed(0)} mg/L`,
      hot,
      m.temp <= 15
    );
  }

  _drawMBRTank(ctx, L, m) {
    const r = L.clar;
    const wt = L.wallT;
    const ix = r.x + wt;
    const iy = r.y + 10;
    const iw = r.w - wt * 2;
    const ih = r.h - wt - 10;
    const hot = this._isHot('clarifier', m.selectedHotspot);

    this._registerHotspot('clarifier', r.x, r.y, r.w, r.h);

    ctx.fillStyle = '#1e293b';
    ctx.fillRect(ix, r.y, iw, r.h - wt);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, iy, iw, ih);
    ctx.clip();

    // Rich MLSS mixed liquor in MBR membrane tank
    const liqGrad = ctx.createLinearGradient(0, iy, 0, iy + ih);
    liqGrad.addColorStop(0, '#0e7490');
    liqGrad.addColorStop(1, '#164e63');
    ctx.fillStyle = liqGrad;
    ctx.fillRect(ix, iy, iw, ih);

    // Submerged hollow-fiber membrane cassette frame
    const casX = ix + 10;
    const casY = iy + 24;
    const casW = iw - 20;
    const casH = ih - 50;

    // Top & bottom stainless cassette headers
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(casX, casY, casW, 6);
    ctx.fillRect(casX, casY + casH - 6, casW, 6);

    // Parallel vertical hollow-fiber membrane strands (tint browner if TMP is high)
    const foulT = clamp((m.tmp - 10) / 28, 0, 1);
    const fiberCol = lerpColor([241, 245, 249], [217, 160, 91], foulT);
    const strands = Math.max(8, Math.floor(casW / 7));
    ctx.strokeStyle = fiberCol;
    ctx.lineWidth = 2;
    for (let s = 0; s < strands; s++) {
      const fx = casX + 4 + ((casW - 8) * s) / Math.max(1, strands - 1);
      const sway = Math.sin(this._time * 5 + s * 0.9) * 1.4;
      ctx.beginPath();
      ctx.moveTo(fx, casY + 6);
      ctx.quadraticCurveTo(fx + sway, casY + casH * 0.5, fx, casY + casH - 6);
      ctx.stroke();
    }

    // Coarse-bubble air scouring under cassettes
    ctx.fillStyle = 'rgba(224, 242, 254, 0.72)';
    for (let i = 0; i < 16; i++) {
      const u = (i + 0.5) / 16;
      const v = 1 - ((this._time * 0.7 + i * 0.13) % 1);
      const bx = casX + u * casW;
      const by = casY + v * (casH + 14);
      ctx.beginPath();
      ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crystal-clear permeate suction header pipe going up and right
    this._drawMetallicPipe(ctx, casX + casW * 0.5, casY, casX + casW * 0.5, iy + 8, 6, '#0284c7', '#bae6fd');
    this._drawMetallicPipe(ctx, casX + casW * 0.5, iy + 8, ix + iw + 2, iy + 8, 6, '#0284c7', '#bae6fd');

    // Backwash bright cyan reverse-jet spray animation
    if (this._anim.backwashPulse > 0.03) {
      const bp = this._anim.backwashPulse;
      ctx.fillStyle = `rgba(34, 211, 238, ${bp * 0.55})`;
      ctx.fillRect(casX - 4, casY, casW + 8, casH);
      ctx.strokeStyle = `rgba(236, 254, 255, ${bp * 0.9})`;
      ctx.lineWidth = 2;
      for (let j = 0; j < 8; j++) {
        const jy = casY + 10 + (j / 7) * (casH - 20);
        ctx.beginPath();
        ctx.moveTo(casX, jy);
        ctx.lineTo(casX - 8 * bp, jy);
        ctx.moveTo(casX + casW, jy);
        ctx.lineTo(casX + casW + 8 * bp, jy);
        ctx.stroke();
      }
    }

    // TMP (kPa) Pressure Gauge badge (green < 22, amber 22..30, red > 30)
    const tmpColor = m.tmp > 30 ? '#ef4444' : m.tmp > 22 ? '#f59e0b' : '#10b981';
    const bw = Math.min(iw - 8, 92);
    roundRectPath(ctx, ix + (iw - bw) * 0.5, iy + 4, bw, 20, 4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
    ctx.fill();
    ctx.strokeStyle = tmpColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = `700 ${L.compact ? 8.5 : 9.5}px "JetBrains Mono", monospace`;
    ctx.fillStyle = tmpColor === '#10b981' ? '#a7f3d0' : tmpColor === '#f59e0b' ? '#fde68a' : '#fca5a5';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`TMP ${m.tmp.toFixed(1)} kPa`, ix + iw * 0.5, iy + 14.5);

    ctx.restore();

    this._drawConcreteTankShell(
      ctx,
      r,
      wt,
      L.compact ? 'MÀNG MBR' : 'BỂ LỌC MÀNG MBR',
      `TSS ${m.TSS_eff.toFixed(1)} mg/L`,
      hot,
      m.temp <= 15
    );
  }

  _drawBlower(ctx, L, m) {
    const b = L.blower;
    const hot = this._isHot('blower', m.selectedHotspot);
    this._registerHotspot('blower', b.x, b.y, b.w, b.h);

    const doNorm = clamp((m.doSet - 0.4) / 4.6, 0, 1);
    const vib =
      !m.paused && !this._reducedMotion ? Math.sin(this._time * 48) * (0.3 + doNorm * 1.0) : 0;

    ctx.save();
    ctx.translate(vib, 0);

    // Air header pipe routed cleanly along concrete foundation plinth so it never crosses Anoxic tank text
    const airY = L.groundY + 4;
    const airThick = L.compact ? 4.5 : 6;
    this._drawMetallicPipe(ctx, b.x + b.w * 0.5, b.y + b.h - 2, b.x + b.w * 0.5, airY, airThick, '#0284c7', '#bae6fd');
    this._drawMetallicPipe(ctx, b.x + b.w * 0.5, airY, L.aer.x + 14, airY, airThick, '#0284c7', '#bae6fd');
    this._drawMetallicPipe(ctx, L.aer.x + 14, airY, L.aer.x + 14, L.groundY - L.wallT - 6, airThick, '#0284c7', '#bae6fd');

    if (hot) {
      roundRectPath(ctx, b.x - 4, b.y - 4, b.w + 8, b.h + 8, 8);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Blower housing
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 7);
    const bodyGrad = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
    bodyGrad.addColorStop(0, '#38bdf8');
    bodyGrad.addColorStop(0.22, '#0284c7');
    bodyGrad.addColorStop(1, '#0c4a6e');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Spinning impeller fan window
    const fx = b.x + b.w * 0.5;
    const fy = b.y + b.h * 0.56;
    const fr = Math.min(b.w, b.h) * 0.28;
    ctx.beginPath();
    ctx.arc(fx, fy, fr + 2, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(this._anim.impellerAngle);
    ctx.fillStyle = '#e0f2fe';
    for (let k = 0; k < 5; k++) {
      ctx.rotate((Math.PI * 2) / 5);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(fr * 0.9, -2.5);
      ctx.lineTo(fr * 0.9, 2.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.restore();

    // Analog DO Dial Gauge mounted on top of blower!
    const gx = b.x + b.w * 0.5;
    const gy = b.y - 2;
    const gr = L.compact ? 11 : 14;
    ctx.beginPath();
    ctx.arc(gx, gy, gr, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Optimal DO green arc (1.8..3.0 mg/L)
    const startAng = Math.PI * 0.78;
    const sweep = Math.PI * 1.44;
    ctx.beginPath();
    ctx.arc(gx, gy, gr - 3, startAng + sweep * 0.3, startAng + sweep * 0.62);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Rotating needle driven by controls.doSet
    const needleAng = startAng + doNorm * sweep;
    ctx.strokeStyle = m.doSet < 1.5 ? '#ef4444' : '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + Math.cos(needleAng) * (gr - 3), gy + Math.sin(needleAng) * (gr - 3));
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gx, gy, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();

    // Label
    ctx.font = `700 ${L.compact ? 7.5 : 8.5}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('BLOWER', b.x + b.w * 0.5, b.y + b.h - 2);
    ctx.restore();
  }

  _drawAlkaliHopper(ctx, L, m) {
    const a = L.alkali;
    const hot = this._isHot('alkali', m.selectedHotspot);
    this._registerHotspot('alkali', a.x, a.y, a.w, a.h);

    ctx.save();
    if (hot) {
      roundRectPath(ctx, a.x - 4, a.y - 4, a.w + 8, a.h + 8, 6);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Trapezoidal chemical dosing hopper
    const cx = a.x + a.w * 0.5;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + a.w, a.y);
    ctx.lineTo(a.x + a.w * 0.72, a.y + a.h * 0.76);
    ctx.lineTo(a.x + a.w * 0.28, a.y + a.h * 0.76);
    ctx.closePath();

    const hopGrad = ctx.createLinearGradient(a.x, a.y, a.x + a.w, a.y);
    hopGrad.addColorStop(0, '#f8fafc');
    hopGrad.addColorStop(0.6, '#e2e8f0');
    hopGrad.addColorStop(1, '#94a3b8');
    ctx.fillStyle = hopGrad;
    ctx.fill();
    ctx.strokeStyle = m.pH < 6.8 ? '#ef4444' : '#334155';
    ctx.lineWidth = m.pH < 6.8 ? 2 : 1.3;
    ctx.stroke();

    // Discharge nozzle
    ctx.fillStyle = '#475569';
    ctx.fillRect(cx - 5, a.y + a.h * 0.76, 10, a.h * 0.24);

    // Label
    ctx.font = `700 ${L.compact ? 8 : 9}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KIỀM', cx, a.y + a.h * 0.28);
    ctx.font = `700 ${L.compact ? 7.5 : 8.5}px "JetBrains Mono", monospace`;
    ctx.fillStyle = m.alkDose > 0 ? '#0369a1' : '#64748b';
    ctx.fillText(`${Math.round(m.alkDose)}`, cx, a.y + a.h * 0.56);
    ctx.restore();
  }

  _drawEffluentAndBeacon(ctx, L, m) {
    const e = L.eff;
    const weirY = L.tankTop + 18;
    const chanY = L.groundY - 16;

    // Effluent cascade waterfall — water clarity driven by actual TSS_eff
    ctx.save();
    const tss = m.TSS_eff;
    let waterCol = 'rgba(69, 209, 232, 0.86)'; // crystal-clear <= 10 mg/L (incl. MBR)
    let chanCol = '#45d1e8';
    if (tss > 28) {
      waterCol = 'rgba(180, 128, 72, 0.84)';
      chanCol = '#a16207';
    } else if (tss > 25) {
      waterCol = 'rgba(115, 168, 152, 0.82)';
      chanCol = '#5c9487';
    } else if (tss > 10) {
      waterCol = 'rgba(46, 196, 182, 0.82)';
      chanCol = '#0ea5e9';
    }
    ctx.fillStyle = waterCol;
    ctx.beginPath();
    ctx.moveTo(L.clar.x + L.clar.w, weirY);
    ctx.quadraticCurveTo(e.x + 14, weirY, e.x + 16, chanY);
    ctx.lineTo(e.x + 6, chanY);
    ctx.quadraticCurveTo(e.x + 5, weirY + 10, L.clar.x + L.clar.w, weirY + 8);
    ctx.closePath();
    ctx.fill();

    // Animated white foam streaks in waterfall
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const u = (this._time * 1.4 + i * 0.33) % 1;
      const fy = lerp(weirY + 6, chanY - 4, u);
      ctx.beginPath();
      ctx.moveTo(e.x + 9, fy);
      ctx.lineTo(e.x + 11, fy + 7);
      ctx.stroke();
    }

    // Discharge channel
    ctx.fillStyle = chanCol;
    ctx.fillRect(e.x, chanY, e.w + 14, 16);
    ctx.fillStyle = '#334155';
    ctx.fillRect(e.x, chanY + 14, e.w + 14, 4);

    // Rotating QCVN Compliance Beacon on mast
    const bx = e.x + Math.min(e.w * 0.58, 34);
    const by = weirY - 18;
    // Mast pole
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, chanY);
    ctx.lineTo(bx, by + 8);
    ctx.stroke();

    const beaconColor =
      m.beacon === 'ok' ? '#10b981' : m.beacon === 'warn' ? '#f59e0b' : '#ef4444';
    const pulse = m.beacon === 'fail' ? 0.55 + 0.45 * Math.sin(this._time * 10) : 0.85;

    // Rotating light cone glow
    ctx.save();
    ctx.translate(bx, by);
    ctx.beginPath();
    ctx.arc(0, 0, 16 + (m.beacon === 'fail' ? 4 * pulse : 0), 0, Math.PI * 2);
    ctx.fillStyle =
      m.beacon === 'ok'
        ? 'rgba(16, 185, 129, 0.25)'
        : m.beacon === 'warn'
        ? 'rgba(245, 158, 11, 0.32)'
        : `rgba(239, 68, 68, ${0.42 * pulse})`;
    ctx.fill();

    // Beacon dome
    ctx.beginPath();
    ctx.arc(0, 0, 8, Math.PI, 0);
    ctx.lineTo(8, 5);
    ctx.lineTo(-8, 5);
    ctx.closePath();
    ctx.fillStyle = beaconColor;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Rotating specular reflector
    const rx = Math.cos(this._anim.beaconAngle) * 4;
    ctx.beginPath();
    ctx.arc(rx, -1.5, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // QCVN mini label
    ctx.font = `800 ${L.compact ? 8 : 9}px "JetBrains Mono", monospace`;
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('QCVN', 0, -11);
    ctx.restore();

    ctx.restore();
  }

  _drawMicroscopeButton(ctx, L, m) {
    const { cx, cy, r } = L.micro;
    const hot = this._isHot('microscope', m.selectedHotspot);
    this._registerHotspot('microscope', cx - r, cy - r, r * 2, r * 2);

    ctx.save();
    const pulse = 0.5 + 0.5 * Math.sin(this._time * 3.4);

    // Inviting soft cyan glow ring
    ctx.beginPath();
    ctx.arc(cx, cy, r + 4 + pulse * 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = hot ? 'rgba(56, 189, 248, 0.92)' : `rgba(56, 189, 248, ${0.32 + pulse * 0.35})`;
    ctx.lineWidth = hot ? 2.8 : 2;
    ctx.stroke();

    // Optical badge disc
    const discGrad = ctx.createRadialGradient(cx - 5, cy - 5, 2, cx, cy, r);
    discGrad.addColorStop(0, hot ? '#0284c7' : '#0f172a');
    discGrad.addColorStop(1, '#0c4a6e');
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = discGrad;
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Microscope emoji / crisp vector icon + label
    ctx.font = `${L.compact ? 14 : 16}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔬', cx, cy - (L.compact ? 3 : 4));

    ctx.font = `700 ${L.compact ? 7 : 8}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('Soi Bùn', cx, cy + (L.compact ? 9 : 11));
    ctx.restore();
  }

  _drawColdParticles(ctx, L) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    for (const d of this._weatherDrops) {
      ctx.beginPath();
      ctx.arc(d.x * L.w, d.y * L.groundY, d.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawTopHUD(ctx, L, m) {
    // Temperature climate pill top-left
    ctx.save();
    const pillW = L.compact ? 78 : 96;
    roundRectPath(ctx, 10, 8, pillW, 20, 10);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.font = `700 ${L.compact ? 9 : 10}px "JetBrains Mono", monospace`;
    ctx.fillStyle = m.temp <= 15 ? '#93c5fd' : m.temp >= 24 ? '#fde047' : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const icon = m.temp <= 15 ? '❄' : m.temp >= 24 ? '☀' : '⛅';
    ctx.fillText(`${icon} ${m.temp.toFixed(0)}°C`, 10 + pillW * 0.5, 18.5);

    // Subtle red edge alarm flash
    if (this._anim.alarmFlash > 0.02) {
      ctx.strokeStyle = `rgba(239, 68, 68, ${this._anim.alarmFlash * 0.75})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, L.w - 8, L.h - 8);
    }

    // Subtle paused pill
    if (m.paused) {
      const pw = 92;
      roundRectPath(ctx, L.w * 0.5 - pw * 0.5, 8, pw, 22, 11);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⏸ TẠM DỪNG', L.w * 0.5, 19.5);
    }
    ctx.restore();
  }

  _drawFloatingTexts(ctx) {
    if (this._floatingTexts.length === 0) return;
    ctx.save();
    for (const ft of this._floatingTexts) {
      const t = ft.age / ft.duration;
      const alpha = t < 0.15 ? t / 0.15 : t > 0.7 ? (1 - t) / 0.3 : 1;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.font = '800 13px "Inter", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Crisp dark outline for legibility over any background
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.restore();
  }

  _drawStamp(ctx, L, st) {
    const t = st.age / st.duration;
    // Elastic pop-in -> hold -> fade-out
    let scale = 1;
    if (t < 0.14) {
      const u = t / 0.14;
      scale = lerp(1.65, 0.96, u);
    } else if (t < 0.22) {
      scale = lerp(0.96, 1.0, (t - 0.14) / 0.08);
    }
    const alpha = t > 0.75 ? (1 - t) / 0.25 : 1;

    ctx.save();
    ctx.translate(L.w * 0.5, L.h * 0.44);
    ctx.rotate(-0.08);
    ctx.scale(scale, scale);
    ctx.globalAlpha = clamp(alpha, 0, 1);

    const sw = L.compact ? 186 : 230;
    const sh = L.compact ? 44 : 52;
    roundRectPath(ctx, -sw * 0.5, -sh * 0.5, sw, sh, 10);
    ctx.fillStyle = st.bg;
    ctx.fill();
    ctx.strokeStyle = st.border;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.font = `900 ${L.compact ? 17 : 21}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = st.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(st.text, 0, 1);
    ctx.restore();
  }
}
