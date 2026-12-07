/**
 * MicroscopeView — 60fps Phase-Contrast Activated Sludge Optical Renderer.
 * Visualizes microbial flocs, stalked ciliates (Vorticella), filamentous bridging,
 * right-angle branching Nocardia with lipid-air bubbles, and N2 denitrification gas bubbles.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic seeded PRNG (Mulberry32) so floc geometry stays stable across frames
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEFAULT_PROFILE = Object.freeze({
  condition: 'healthy',
  severity: 'ok',
  title: 'Bông bùn khỏe mạnh',
  summary: 'Bông bùn nén chặt, trùng lông Vorticella hoạt động tốt.',
  remedy: 'Duy trì DO 2.0–2.5 mg/L và SRT ổn định.',
  flocDensity: 0.72,
  filamentIndex: 0.12,
  nocardiaIndex: 0.08,
  n2Bubbles: 0.05,
  ciliateActivity: 0.75,
  clarity: 0.85,
});

export class MicroscopeView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.width = 320;
    this.height = 320;
    this.dpr = 1;

    this._rafId = null;
    this._running = false;
    this._lastTime = 0;
    this._time = 0;
    this._reducedMotion = false;

    if (typeof window !== 'undefined' && window.matchMedia) {
      this._reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    this._profile = { ...DEFAULT_PROFILE };
    this._flocs = [];
    this._filaments = [];
    this._nocardia = [];
    this._ciliates = [];
    this._n2Bubbles = [];
    this._debris = [];

    this._initEntities();
    this.resize();
  }

  _initEntities() {
    const rand = mulberry32(20260405);

    // 1. Organic multi-lobed flocs in normalized lens coordinates (-1..1)
    this._flocs = [];
    for (let i = 0; i < 15; i++) {
      const angle = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * 0.68;
      const baseR = 0.085 + rand() * 0.115;
      const lobes = 12 + Math.floor(rand() * 6);
      const offsets = [];
      for (let k = 0; k < lobes; k++) {
        const theta = (k / lobes) * Math.PI * 2;
        const harmonic =
          1 +
          0.16 * Math.sin(theta * 3 + rand() * 4) +
          0.11 * Math.cos(theta * 5 + rand() * 4) +
          (rand() - 0.5) * 0.16;
        offsets.push(harmonic);
      }
      // Internal dark microbial granules
      const granules = [];
      const gCount = 6 + Math.floor(rand() * 7);
      for (let g = 0; g < gCount; g++) {
        const ga = rand() * Math.PI * 2;
        const gd = rand() * 0.62;
        granules.push({
          dx: Math.cos(ga) * gd,
          dy: Math.sin(ga) * gd,
          r: 0.12 + rand() * 0.18,
          alpha: 0.25 + rand() * 0.35,
        });
      }

      this._flocs.push({
        x: Math.cos(angle) * dist,
        y: Math.sin(angle) * dist,
        baseR,
        rot: rand() * Math.PI * 2,
        rotSpeed: (rand() - 0.5) * 0.08,
        driftPhase: rand() * Math.PI * 2,
        driftAmp: 0.012 + rand() * 0.018,
        offsets,
        granules,
        order: i / 15,
        tint: rand(),
      });
    }

    // 2. Filamentous bacteria strands (bridging between flocs & radiating)
    this._filaments = [];
    for (let i = 0; i < 48; i++) {
      const fA = this._flocs[i % this._flocs.length];
      const fB = this._flocs[(i * 7 + 3) % this._flocs.length];
      const isBridge = i % 3 !== 0;
      const startAngle = rand() * Math.PI * 2;
      this._filaments.push({
        fA,
        fB,
        isBridge,
        angle: startAngle,
        length: 0.22 + rand() * 0.42,
        curve: (rand() - 0.5) * 0.26,
        phase: rand() * Math.PI * 2,
        freq: 0.7 + rand() * 0.9,
        threshold: i / 48,
        width: 0.9 + rand() * 0.9,
      });
    }

    // 3. Right-angle branching Nocardia clusters + clinging lipid/gas micro-bubbles
    this._nocardia = [];
    for (let i = 0; i < 18; i++) {
      const host = this._flocs[(i * 5 + 1) % this._flocs.length];
      const baseAngle = rand() * Math.PI * 2;
      const branches = [];
      const bCount = 4 + Math.floor(rand() * 4);
      for (let b = 0; b < bCount; b++) {
        const t = 0.22 + (b / bCount) * 0.68;
        const side = b % 2 === 0 ? 1 : -1;
        const subLen = 0.045 + rand() * 0.065;
        const hasTwig = rand() > 0.45;
        branches.push({ t, side, subLen, hasTwig, twigSide: rand() > 0.5 ? 1 : -1 });
      }
      const bubbles = [];
      const bubCount = 3 + Math.floor(rand() * 4);
      for (let b = 0; b < bubCount; b++) {
        bubbles.push({
          t: 0.2 + rand() * 0.75,
          offset: (rand() - 0.5) * 0.07,
          r: 0.012 + rand() * 0.022,
        });
      }
      this._nocardia.push({
        host,
        angle: baseAngle,
        len: 0.14 + rand() * 0.18,
        branches,
        bubbles,
        phase: rand() * Math.PI * 2,
        threshold: i / 18,
      });
    }

    // 4. Stalked ciliates (Vorticella) anchored on floc rims
    this._ciliates = [];
    for (let i = 0; i < 8; i++) {
      const host = this._flocs[(i * 2 + 1) % this._flocs.length];
      this._ciliates.push({
        host,
        anchorAngle: rand() * Math.PI * 2,
        stalkLen: 0.12 + rand() * 0.09,
        bellSize: 0.042 + rand() * 0.018,
        cyclePeriod: 3.2 + rand() * 3.4,
        cycleOffset: rand() * 6.0,
        swayPhase: rand() * Math.PI * 2,
        threshold: i / 8,
      });
    }

    // 5. N2 gas bubbles nucleating from floc cores and rising
    this._n2Bubbles = [];
    for (let i = 0; i < 28; i++) {
      const host = this._flocs[i % this._flocs.length];
      this._n2Bubbles.push({
        host,
        progress: rand(),
        speed: 0.14 + rand() * 0.18,
        driftX: (rand() - 0.5) * 0.06,
        maxR: 0.016 + rand() * 0.032,
        wobblePhase: rand() * Math.PI * 2,
        threshold: i / 28,
      });
    }

    // 6. Background suspended pin-floc / turbidity specks
    this._debris = [];
    for (let i = 0; i < 65; i++) {
      const a = rand() * Math.PI * 2;
      const d = Math.sqrt(rand()) * 0.94;
      this._debris.push({
        x: Math.cos(a) * d,
        y: Math.sin(a) * d,
        vx: (rand() - 0.5) * 0.035,
        vy: (rand() - 0.5) * 0.035,
        r: 0.005 + rand() * 0.011,
        order: i / 65,
      });
    }
  }

  setProfile(profile) {
    if (!profile || typeof profile !== 'object') return;
    this._profile = {
      ...DEFAULT_PROFILE,
      ...profile,
      flocDensity: clamp(Number(profile.flocDensity ?? DEFAULT_PROFILE.flocDensity), 0, 1),
      filamentIndex: clamp(Number(profile.filamentIndex ?? DEFAULT_PROFILE.filamentIndex), 0, 1),
      nocardiaIndex: clamp(Number(profile.nocardiaIndex ?? DEFAULT_PROFILE.nocardiaIndex), 0, 1),
      n2Bubbles: clamp(Number(profile.n2Bubbles ?? DEFAULT_PROFILE.n2Bubbles), 0, 1),
      ciliateActivity: clamp(Number(profile.ciliateActivity ?? DEFAULT_PROFILE.ciliateActivity), 0, 1),
      clarity: clamp(Number(profile.clarity ?? DEFAULT_PROFILE.clarity), 0, 1),
    };
    if (!this._running) {
      this._render();
    }
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(120, Math.round(rect.width || this.canvas.clientWidth || 300));
    const cssH = Math.max(120, Math.round(rect.height || this.canvas.clientHeight || 300));
    this.dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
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
    this._lastTime = performance.now();
    const tick = (now) => {
      if (!this._running) return;
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
      this._lastTime = now;
      const dt = this._reducedMotion ? rawDt * 0.18 : rawDt;
      this._time += dt;
      this._update(dt);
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

  _update(dt) {
    for (const d of this._debris) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.x * d.x + d.y * d.y > 0.94) {
        d.x *= -0.9;
        d.y *= -0.9;
      }
    }
    for (const b of this._n2Bubbles) {
      b.progress += b.speed * dt;
      if (b.progress >= 1) b.progress -= 1;
    }
  }

  _flocPos(f, cx, cy, R) {
    const t = this._time;
    const dx = Math.sin(t * 0.45 + f.driftPhase) * f.driftAmp;
    const dy = Math.cos(t * 0.38 + f.driftPhase * 1.3) * f.driftAmp;
    return {
      x: cx + (f.x + dx) * R,
      y: cy + (f.y + dy) * R,
      rot: f.rot + t * f.rotSpeed,
    };
  }

  _render() {
    const ctx = this.ctx;
    if (!ctx) return;

    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const R = Math.min(w, h) * 0.46;
    const p = this._profile;

    ctx.clearRect(0, 0, w, h);

    // Outer eyepiece housing shadow
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R + 7, 0, Math.PI * 2);
    const bezelGrad = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    bezelGrad.addColorStop(0, '#334155');
    bezelGrad.addColorStop(0.5, '#0f172a');
    bezelGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = bezelGrad;
    ctx.fill();

    // Subtle status accent ring around eyepiece
    const ringColor =
      p.severity === 'danger'
        ? 'rgba(239, 68, 68, 0.72)'
        : p.severity === 'warn'
        ? 'rgba(245, 158, 11, 0.72)'
        : 'rgba(16, 185, 129, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = ringColor;
    ctx.stroke();
    ctx.restore();

    // Clip to circular optical field of view
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    // 1. Phase-contrast optical background (bright ivory-sage center -> deep teal-slate edge)
    const turbidity = 1 - p.clarity;
    const bgGrad = ctx.createRadialGradient(
      cx - R * 0.12,
      cy - R * 0.14,
      R * 0.05,
      cx,
      cy,
      R * 1.04
    );
    bgGrad.addColorStop(0, turbidity > 0.5 ? '#dfe4cf' : '#e7f1e6');
    bgGrad.addColorStop(0.55, turbidity > 0.5 ? '#bac5a6' : '#c3d9cc');
    bgGrad.addColorStop(0.86, '#7a988e');
    bgGrad.addColorStop(1, '#263839');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Subtle optical grid / reticle
    ctx.save();
    ctx.strokeStyle = 'rgba(20, 48, 46, 0.11)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.85, cy);
    ctx.lineTo(cx + R * 0.85, cy);
    ctx.moveTo(cx, cy - R * 0.85);
    ctx.lineTo(cx, cy + R * 0.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Turbidity / pin-floc background specks
    const debrisCutoff = clamp(0.18 + turbidity * 0.82, 0.15, 1);
    for (const d of this._debris) {
      if (d.order > debrisCutoff) continue;
      const dx = cx + d.x * R;
      const dy = cy + d.y * R;
      const dr = Math.max(1.1, d.r * R);
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(74, 72, 48, ${0.18 + turbidity * 0.28})`;
      ctx.fill();
    }

    // 3. Filamentous bacteria bridging between flocs (when filamentIndex > 0.25)
    if (p.filamentIndex > 0.25) {
      const filStrength = clamp((p.filamentIndex - 0.25) / 0.75, 0, 1);
      ctx.save();
      ctx.lineCap = 'round';
      for (const fil of this._filaments) {
        if (fil.threshold > filStrength) continue;
        const posA = this._flocPos(fil.fA, cx, cy, R);
        const sway = Math.sin(this._time * fil.freq + fil.phase) * R * 0.032;

        let x2, y2;
        if (fil.isBridge) {
          const posB = this._flocPos(fil.fB, cx, cy, R);
          x2 = posB.x;
          y2 = posB.y;
        } else {
          x2 = posA.x + Math.cos(fil.angle) * fil.length * R;
          y2 = posA.y + Math.sin(fil.angle) * fil.length * R;
        }
        const mx = (posA.x + x2) * 0.5 + (y2 - posA.y) * fil.curve + sway;
        const my = (posA.y + y2) * 0.5 - (x2 - posA.x) * fil.curve - sway * 0.6;

        // Bright phase-contrast sheath halo
        ctx.beginPath();
        ctx.moveTo(posA.x, posA.y);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.strokeStyle = `rgba(244, 255, 240, ${0.35 + filStrength * 0.25})`;
        ctx.lineWidth = fil.width + 1.8;
        ctx.stroke();

        // Slender dark filament core
        ctx.beginPath();
        ctx.moveTo(posA.x, posA.y);
        ctx.quadraticCurveTo(mx, my, x2, y2);
        ctx.strokeStyle = `rgba(56, 68, 52, ${0.58 + filStrength * 0.3})`;
        ctx.lineWidth = fil.width;
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Organic activated sludge flocs
    const activeFlocs = Math.max(4, Math.round(lerp(5, this._flocs.length, p.flocDensity)));
    for (let i = 0; i < activeFlocs; i++) {
      const f = this._flocs[i];
      this._drawFloc(ctx, f, cx, cy, R, p);
    }

    // 5. Right-angle branching Nocardia + clinging lipid/air micro-bubbles (nocardiaIndex > 0.25)
    if (p.nocardiaIndex > 0.25) {
      const nocStrength = clamp((p.nocardiaIndex - 0.25) / 0.75, 0, 1);
      this._drawNocardia(ctx, cx, cy, R, nocStrength);
    }

    // 6. Stalked ciliates (Vorticella) when ciliateActivity > 0.25
    if (p.ciliateActivity > 0.25) {
      const cilStrength = clamp((p.ciliateActivity - 0.25) / 0.75, 0, 1);
      this._drawCiliates(ctx, cx, cy, R, cilStrength);
    }

    // 7. Rising N2 gas bubbles from floc cores when n2Bubbles > 0.2
    if (p.n2Bubbles > 0.2) {
      const n2Strength = clamp((p.n2Bubbles - 0.2) / 0.8, 0, 1);
      this._drawN2Bubbles(ctx, cx, cy, R, n2Strength);
    }

    // 8. Optical lens glass refraction glint & vignette
    const vigGrad = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
    vigGrad.addColorStop(0, 'rgba(15, 23, 42, 0)');
    vigGrad.addColorStop(1, 'rgba(10, 22, 24, 0.56)');
    ctx.fillStyle = vigGrad;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Top-left soft curved glass specular sheen
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx - R * 0.34, cy - R * 0.38, R * 0.34, R * 0.14, -0.65, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.fill();
    ctx.restore();

    // 9. Micrometer scale bar (100 µm) + 400× PH2 label inside lens
    this._drawScaleOverlay(ctx, cx, cy, R);

    ctx.restore();
  }

  _drawFloc(ctx, f, cx, cy, R, p) {
    const pos = this._flocPos(f, cx, cy, R);
    const scale = lerp(0.84, 1.15, p.flocDensity) * (p.filamentIndex > 0.5 ? 0.92 : 1.0);
    const rad = f.baseR * R * scale;
    const pts = [];
    const n = f.offsets.length;

    for (let k = 0; k < n; k++) {
      const theta = pos.rot + (k / n) * Math.PI * 2;
      const r = rad * f.offsets[k];
      pts.push({
        x: pos.x + Math.cos(theta) * r,
        y: pos.y + Math.sin(theta) * r,
      });
    }

    const traceSmoothBlob = () => {
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const curr = pts[k];
        const next = pts[(k + 1) % n];
        const mx = (curr.x + next.x) * 0.5;
        const my = (curr.y + next.y) * 0.5;
        if (k === 0) {
          const prev = pts[n - 1];
          ctx.moveTo((prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
        }
        ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
      }
      ctx.closePath();
    };

    // Phase-contrast bright diffraction halo around organic floc
    ctx.save();
    traceSmoothBlob();
    ctx.strokeStyle = 'rgba(242, 255, 236, 0.58)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // Organic translucent brown-olive floc body
    const bodyGrad = ctx.createRadialGradient(
      pos.x - rad * 0.18,
      pos.y - rad * 0.18,
      rad * 0.08,
      pos.x,
      pos.y,
      rad * 1.15
    );
    const darkTint = f.tint > 0.5 ? '#5b4c2d' : '#4f4a2e';
    const midTint = f.tint > 0.5 ? '#7c6941' : '#6f6b44';
    bodyGrad.addColorStop(0, darkTint);
    bodyGrad.addColorStop(0.55, midTint);
    bodyGrad.addColorStop(1, 'rgba(130, 124, 82, 0.52)');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Crisp dark phase outline
    ctx.strokeStyle = 'rgba(42, 38, 22, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Internal dense microbial nuclei & granules
    ctx.clip();
    for (const g of f.granules) {
      const gx = pos.x + g.dx * rad;
      const gy = pos.y + g.dy * rad;
      const gr = Math.max(1.4, g.r * rad);
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(34, 28, 16, ${g.alpha})`;
      ctx.fill();
    }
    ctx.restore();
  }

  _drawNocardia(ctx, cx, cy, R, strength) {
    ctx.save();
    ctx.lineCap = 'round';
    for (const cluster of this._nocardia) {
      if (cluster.threshold > strength) continue;
      const pos = this._flocPos(cluster.host, cx, cy, R);
      const sway = Math.sin(this._time * 1.1 + cluster.phase) * 0.07;
      const ang = cluster.angle + sway;
      const len = cluster.len * R * (0.75 + strength * 0.35);

      const x1 = pos.x;
      const y1 = pos.y;
      const x2 = x1 + Math.cos(ang) * len;
      const y2 = y1 + Math.sin(ang) * len;

      // Main golden-brown Nocardia trunk
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(255, 248, 220, 0.55)';
      ctx.lineWidth = 3.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = 'rgba(138, 88, 24, 0.88)';
      ctx.lineWidth = 1.65;
      ctx.stroke();

      // Right-angle (~90°) signature Nocardia branches
      for (const b of cluster.branches) {
        const bx = lerp(x1, x2, b.t);
        const by = lerp(y1, y2, b.t);
        const bAng = ang + b.side * (Math.PI * 0.48); // ~86-90 degrees
        const bLen = b.subLen * R;
        const bx2 = bx + Math.cos(bAng) * bLen;
        const by2 = by + Math.sin(bAng) * bLen;

        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx2, by2);
        ctx.strokeStyle = 'rgba(148, 92, 22, 0.85)';
        ctx.lineWidth = 1.35;
        ctx.stroke();

        if (b.hasTwig) {
          const tAng = bAng + b.twigSide * (Math.PI * 0.5);
          const tx1 = lerp(bx, bx2, 0.55);
          const ty1 = lerp(by, by2, 0.55);
          ctx.beginPath();
          ctx.moveTo(tx1, ty1);
          ctx.lineTo(tx1 + Math.cos(tAng) * bLen * 0.58, ty1 + Math.sin(tAng) * bLen * 0.58);
          ctx.stroke();
        }
      }

      // Glistening lipid / air micro-bubbles clinging to hydrophobic Nocardia filaments
      for (const bub of cluster.bubbles) {
        const px = lerp(x1, x2, bub.t) - Math.sin(ang) * bub.offset * R;
        const py = lerp(y1, y2, bub.t) + Math.cos(ang) * bub.offset * R;
        const br = Math.max(2.2, bub.r * R);

        ctx.beginPath();
        ctx.arc(px, py, br, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 250, 225, 0.65)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(180, 120, 38, 0.78)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // Specular sparkle dot
        ctx.beginPath();
        ctx.arc(px - br * 0.32, py - br * 0.32, br * 0.28, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _drawCiliates(ctx, cx, cy, R, strength) {
    ctx.save();
    for (const c of this._ciliates) {
      if (c.threshold > strength) continue;
      const pos = this._flocPos(c.host, cx, cy, R);
      const anchorR = c.host.baseR * R * 0.85;
      const ax = pos.x + Math.cos(c.anchorAngle + pos.rot * 0.4) * anchorR;
      const ay = pos.y + Math.sin(c.anchorAngle + pos.rot * 0.4) * anchorR;

      // Periodic Vorticella spring recoil & smooth extension
      const phase = ((this._time + c.cycleOffset) % c.cyclePeriod) / c.cyclePeriod;
      let ext = 1.0;
      if (phase < 0.08) {
        // Rapid snap contraction
        ext = lerp(1.0, 0.32, phase / 0.08);
      } else if (phase < 0.32) {
        // Gradual elastic extension
        const u = (phase - 0.08) / 0.24;
        ext = lerp(0.32, 1.0, 1 - Math.pow(1 - u, 2));
      }

      const sway = Math.sin(this._time * 2.1 + c.swayPhase) * 0.22;
      const dir = c.anchorAngle + pos.rot * 0.4 + sway;
      const stalkLen = c.stalkLen * R * ext;
      const bx = ax + Math.cos(dir) * stalkLen;
      const by = ay + Math.sin(dir) * stalkLen;

      // Draw contractile helical stalk
      ctx.beginPath();
      const segs = 12;
      const coils = lerp(5.5, 1.5, ext);
      const coilAmp = lerp(4.2, 1.0, ext);
      const nx = -Math.sin(dir);
      const ny = Math.cos(dir);
      for (let s = 0; s <= segs; s++) {
        const u = s / segs;
        const wave = Math.sin(u * Math.PI * coils) * coilAmp * Math.sin(u * Math.PI);
        const sx = lerp(ax, bx, u) + nx * wave;
        const sy = lerp(ay, by, u) + ny * wave;
        if (s === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.strokeStyle = 'rgba(40, 82, 74, 0.78)';
      ctx.lineWidth = 1.35;
      ctx.stroke();

      // Bell-shaped Vorticella zooid head
      const bellR = c.bellSize * R;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(dir);

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(bellR * 0.4, -bellR * 0.78, bellR * 1.15, -bellR * 0.85, bellR * 1.45, -bellR * 0.52);
      ctx.quadraticCurveTo(bellR * 1.62, 0, bellR * 1.45, bellR * 0.52);
      ctx.bezierCurveTo(bellR * 1.15, bellR * 0.85, bellR * 0.4, bellR * 0.78, 0, 0);
      ctx.closePath();

      const bellGrad = ctx.createRadialGradient(bellR * 0.75, 0, bellR * 0.1, bellR * 0.8, 0, bellR);
      bellGrad.addColorStop(0, 'rgba(240, 255, 245, 0.92)');
      bellGrad.addColorStop(0.7, 'rgba(136, 204, 184, 0.78)');
      bellGrad.addColorStop(1, 'rgba(42, 108, 96, 0.85)');
      ctx.fillStyle = bellGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(26, 72, 64, 0.85)';
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Internal contractile vacuole
      ctx.beginPath();
      ctx.arc(bellR * 0.78, -bellR * 0.14, bellR * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fill();

      // Shimmering cilia vortex around peristome rim when extended
      if (ext > 0.75) {
        const ciliaWave = Math.sin(this._time * 22 + c.swayPhase);
        ctx.strokeStyle = 'rgba(235, 255, 248, 0.72)';
        ctx.lineWidth = 1;
        for (let k = -2; k <= 2; k++) {
          const cyOff = k * bellR * 0.22;
          ctx.beginPath();
          ctx.moveTo(bellR * 1.46, cyOff);
          ctx.lineTo(bellR * (1.76 + 0.12 * ciliaWave), cyOff + (k >= 0 ? 1.8 : -1.8) * ciliaWave);
          ctx.stroke();
        }
      }

      ctx.restore();
    }
    ctx.restore();
  }

  _drawN2Bubbles(ctx, cx, cy, R, strength) {
    ctx.save();
    for (const b of this._n2Bubbles) {
      if (b.threshold > strength) continue;
      const pos = this._flocPos(b.host, cx, cy, R);
      const u = b.progress;
      // Nucleate & grow in floc core (0..0.3), then detach and drift upward
      const grow = clamp(u / 0.28, 0.25, 1);
      const rise = Math.max(0, u - 0.22) * R * 0.78;
      const wobble = Math.sin(this._time * 3.5 + b.wobblePhase) * R * 0.018;
      const bx = pos.x + b.driftX * R * u + wobble;
      const by = pos.y - rise;
      const br = Math.max(2.2, b.maxR * R * grow);

      const alpha = u > 0.85 ? (1 - u) / 0.15 : 0.9;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      const bGrad = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, br * 0.1, bx, by, br);
      bGrad.addColorStop(0, `rgba(255, 255, 255, ${0.9 * alpha})`);
      bGrad.addColorStop(0.65, `rgba(210, 246, 255, ${0.42 * alpha})`);
      bGrad.addColorStop(1, `rgba(38, 86, 108, ${0.72 * alpha})`);
      ctx.fillStyle = bGrad;
      ctx.fill();
      ctx.strokeStyle = `rgba(22, 62, 82, ${0.82 * alpha})`;
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawScaleOverlay(ctx, cx, cy, R) {
    ctx.save();
    // 100 µm scale bar near bottom of circular lens
    const barW = Math.max(36, R * 0.34);
    const bx = cx - barW * 0.5;
    const by = cy + R * 0.76;

    ctx.strokeStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + barW, by);
    ctx.moveTo(bx, by - 4);
    ctx.lineTo(bx, by + 4);
    ctx.moveTo(bx + barW, by - 4);
    ctx.lineTo(bx + barW, by + 4);
    ctx.moveTo(bx + barW * 0.5, by - 2.5);
    ctx.lineTo(bx + barW * 0.5, by + 2.5);
    ctx.stroke();

    ctx.font = `600 ${Math.max(10, Math.round(R * 0.085))}px "JetBrains Mono", monospace, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillText('100 µm', cx, by - 4);

    // Optical magnification tag at top inside lens
    ctx.font = `600 ${Math.max(9, Math.round(R * 0.075))}px "JetBrains Mono", monospace, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.62)';
    ctx.fillText('400× PH2', cx, cy - R * 0.86);
    ctx.restore();
  }
}
