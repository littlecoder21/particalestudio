/*
 * Particle Studio — Canvas 2D particle core.
 *
 * ONE implementation shared by the studio's Canvas 2D renderer and by the exported runtime (the exporter inlines
 * this file, minus the `export` keyword), so the lightweight export draws exactly what the studio draws.
 *
 * It turns 3D particle arrays plus a camera description into screen sprites using only mathematics:
 * view-space transform, perspective (or orthographic) projection, optional roll about the view axis, depth-based
 * size / opacity / colour, surface lighting, then groups particles by (layer, shade, gain, opacity[, depth slice])
 * with a counting sort so the 2D context changes state once per group instead of once per particle.
 *
 * No imports. Typed arrays only inside the frame loop. The only allocations after warm-up are none.
 */
const SHADES = 24, ALPHAS = 8, GAINS = 3, LAYERS = 4;
const ALPHA_LEVELS = [0.06, 0.12, 0.2, 0.3, 0.44, 0.6, 0.78, 1];
const GAIN_MUL = [1, 1.35, 1.8];
const BASE = LAYERS * SHADES * GAINS * ALPHAS;      // bucket keys per kind
const NB = BASE * 2;                                  // ×2: main sprites and halo sprites
const SPRITE = 32;
const MAX_PX = 120;
const AIDX = new Uint8Array(64);
for (let i = 0; i < 64; i++) { const v = i / 63; let best = 0, bd = 9; for (let k = 0; k < ALPHAS; k++) { const d = Math.abs(ALPHA_LEVELS[k] - v); if (d < bd) { bd = d; best = k; } } AIDX[i] = best; }

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const hash = (p) => { const s = Math.sin(p * 127.1) * 43758.5453; return s - Math.floor(s); };

/** Alpha of one sprite pixel at (x, y) in -1…1, the same profiles as the WebGL fragment shader. */
function shapeAlpha(kind, x, y, soft) {
  const r2 = x * x + y * y, r = Math.sqrt(r2);
  switch (kind) {
    case "hard": case "disc": return smooth(1, 0.82, r);
    case "ring": return smooth(0.22, 0, Math.abs(r - 0.72));
    case "spark": return Math.min(1, Math.max(Math.exp(-Math.abs(x) * 14 - Math.abs(y) * 2.5), Math.exp(-Math.abs(y) * 14 - Math.abs(x) * 2.5)) * smooth(1, 0.8, r) + 0.5 * Math.exp(-r2 * 12));
    case "square": return 1 - smooth(0.78, 0.98, Math.max(Math.abs(x), Math.abs(y)));
    case "diamond": return 1 - smooth(0.7, 0.95, Math.abs(x) + Math.abs(y));
    default: return Math.exp(-r2 * (7 + (2.2 - 7) * soft)) * smooth(1, 0.72, r); // soft
  }
}

export function createCanvasCore(options) {
  const makeCanvas = (options && options.createCanvas) || ((w, h) => {
    if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
    const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
  });
  let cap = 0, sx = new Float32Array(0), sy = new Float32Array(0), sp = new Float32Array(0), bk = new Int32Array(0), ord = new Uint32Array(0);
  let counts = new Uint32Array(NB + 1);
  const sprites = new Map(), styles = new Map();
  let styleKey = "";
  const beamOut = { k: 0, t: 0 };
  const stats = { entries: 0, drawn: 0, groups: 0, culled: 0 };

  function ensure(n) {
    if (n <= cap) return;
    cap = Math.max(n, Math.ceil(cap * 1.25));
    sx = new Float32Array(cap); sy = new Float32Array(cap); sp = new Float32Array(cap); bk = new Int32Array(cap); ord = new Uint32Array(cap);
  }
  // Per-channel soft tone mapping, 1 - exp(-c·k), the same curve the WebGL composite applies, so bright particles
  // keep their hue instead of clipping to white.
  function rgbOf(f, li, shade, g) {
    const o = (li * 256 + Math.round((shade / (SHADES - 1)) * 255)) * 4, k = f.colScale * GAIN_MUL[g];
    return [Math.round(255 * (1 - Math.exp(-(f.lut[o] / 255) * k))), Math.round(255 * (1 - Math.exp(-(f.lut[o + 1] / 255) * k))), Math.round(255 * (1 - Math.exp(-(f.lut[o + 2] / 255) * k)))];
  }
  function sprite(f, kind, li, shade, g) {
    const key = kind + "|" + li + "|" + shade + "|" + g;
    let s = sprites.get(key);
    if (s) return s;
    const c = rgbOf(f, li, shade, g);
    s = makeCanvas(SPRITE, SPRITE);
    const sc = s.getContext("2d"), img = sc.createImageData(SPRITE, SPRITE), d = img.data;
    for (let j = 0; j < SPRITE; j++) for (let i = 0; i < SPRITE; i++) {
      const a = shapeAlpha(kind, ((i + 0.5) / SPRITE) * 2 - 1, ((j + 0.5) / SPRITE) * 2 - 1, f.softness), o = (j * SPRITE + i) * 4;
      d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = Math.round(clamp(a, 0, 1) * 255);
    }
    sc.putImageData(img, 0, 0);
    sprites.set(key, s);
    return s;
  }
  function css(f, li, shade, g) {
    const key = li + "|" + shade + "|" + g; let s = styles.get(key);
    if (!s) { const c = rgbOf(f, li, shade, g); s = "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")"; styles.set(key, s); }
    return s;
  }

  /**
   * Draws one frame. `ctx` must already have its composite operation set by the caller ('lighter' for additive).
   * `f` is the frame description documented in lite2dCore.d.ts.
   */
  function draw(ctx, f) {
    const n = f.n | 0;
    stats.entries = stats.drawn = stats.groups = stats.culled = 0;
    if (n <= 0) return stats;
    const key = f.lutId + "|" + f.softness.toFixed(2) + "|" + f.colScale.toFixed(2);
    if (key !== styleKey) { styleKey = key; sprites.clear(); styles.clear(); }
    ensure(n * 3);
    bk.fill(-1, n, n * 3);                      // halo and beam entries are opt-in per frame
    const pos = f.pos, nrm = f.nrm, tt = f.t, szA = f.size, alA = f.alpha, phA = f.phase, layA = f.layer;
    const apS = f.apSize || null, apA = f.apAlpha || null, halo = f.halo || null, vel = f.velColor > 0 && f.vel ? f.vel : null;
    const W = f.W, H = f.H, cx = f.cx, cy = f.cy, ps = f.ps, ortho = !!f.ortho, near = f.near;
    const ex = f.ex, ey = f.ey, ez = f.ez, rx = f.rx, ry = f.ry, rz = f.rz, ux = f.ux, uy = f.uy, uz = f.uz, fx = f.fx, fy = f.fy, fz = f.fz;
    const rc = f.rollC, rs = f.rollS, rolled = rs !== 0 || rc !== 1;
    const focus = f.focus, range = Math.max(0.1, f.range), dFade = f.depthFade, dCol = f.depthColor;
    const sv = f.sizeVar, sAtt = !!f.sizeAtt, edge = f.edge, lit = f.lighting, lx = f.lx, ly = f.ly, lz = f.lz;
    const opa = f.opacity * f.norm, lSize = f.layerSize, lOpa = f.layerOpacity, minA = 0.02;
    const slices = Math.max(1, f.slices | 0), kindMain = f.spriteKind, time = f.time || 0;
    const dc = f.depthCue || null, flick = f.flicker || 0, pulse = f.pulse || 0, glint = f.glint || 0, seed = f.seed || 0, micro = f.micro || 1;
    const haloMul = f.haloSize || 2.6, haloAmt = f.haloAmount || 0.25, beamFn = f.beamFn || null, bOut = beamOut;
    const margin = 64;
    let m = 0;

    for (let i = 0; i < n; i++) {
      bk[i] = -1;
      const o = i * 3, dx = pos[o] - ex, dy = pos[o + 1] - ey, dz = pos[o + 2] - ez;
      const vz = dx * fx + dy * fy + dz * fz;
      if (vz < near) { stats.culled++; continue; }
      const vx = dx * rx + dy * ry + dz * rz, vy = dx * ux + dy * uy + dz * uz, inv = ortho ? ps : ps / vz;
      let px = vx * inv, py = -vy * inv;
      if (rolled) { const qx = px * rc - py * rs; py = px * rs + py * rc; px = qx; }
      px += cx; py += cy;
      if (px < -margin || py < -margin || px > W + margin || py > H + margin) { stats.culled++; continue; }

      const ph = phA[i], li = layA[i] > 3 ? 3 : layA[i];
      // depth 0 (near) … 1 (far) across the formation, as the WebGL shader computes it
      const dzn = clamp((vz - (focus - range)) / (2 * range), 0, 1);
      let sz = f.baseSize * (1 - sv + 2 * sv * hash(ph * 91.7)) * szA[i] * lSize[li];
      if (apS) sz *= apS[i];
      let pxs = ortho ? sz * ps : sAtt ? (sz * ps) / vz : (sz * ps) / focus;

      // brightness from edge (rim) and surface lighting
      const nx = nrm[o], ny = nrm[o + 1], nz = nrm[o + 2], hasN = nx * nx + ny * ny + nz * nz > 0.01;
      const nvz = hasN ? -(nx * fx + ny * fy + nz * fz) : 0;
      const rim = hasN ? 1 - nvz * nvz : 0.5;
      let bright = 1 + edge * (rim * rim * 1.3 - 0.35);
      if (lit > 0) {
        const lam = hasN ? Math.max(0, (nx * rx + ny * ry + nz * rz) * lx + (nx * ux + ny * uy + nz * uz) * ly + nvz * lz) : 0.6;
        bright *= 1 + lit * (0.3 + lam - 1);
      }
      let a = opa * alA[i] * lOpa[li] * (1 + dFade * (0.26 + 0.74 * (1 - dzn) - 1)) * bright;
      if (apA) a *= apA[i];
      if (dc) { pxs *= 1 + dc.amount * dc.size * (0.5 - dzn) * 1.1; a *= (1 - dc.amount * dc.opacity * dzn * 0.85) * (1 - dc.amount * dc.brightness * dzn * 0.7); }
      let flare = 1;
      if (flick > 0) { const r10 = hash(ph * 61.7 + seed * 0.77 + 31), tw = Math.pow(0.5 + 0.5 * Math.sin(time * (9 + 9 * r10) + ph * 61), 2); a *= 1 - flick * 0.6 * tw * 0.45; }
      if (pulse > 0) { const pu = Math.sin(time * 1.1 + ph * 18.85); pxs *= 1 + pulse * 0.22 * pu; a *= 1 + pulse * 0.3 * pu; }
      if (glint > 0 && hash(ph * 83.9 + seed * 1.49 + 23) > 1 - glint * 0.75 - 0.02) {
        const g = Math.pow(Math.max(0, Math.sin(time * (0.4 + 1.1 * hash(ph * 61.7 + seed * 0.77 + 31)) + ph * 47)), 18);
        a *= 1 + g * 1.2; flare = 1 + g * 0.9;
      }
      // sub-pixel particles dim instead of vanishing
      if (pxs < 1) { const e = pxs * micro; a *= Math.min(1, e * e); pxs = 1; } else if (pxs > MAX_PX) pxs = MAX_PX;
      pxs *= flare;
      if (a < minA) continue;

      let t = tt[i] + dCol * (dzn - 0.5);
      if (vel) { const sx2 = vel[o], sy2 = vel[o + 1], sz2 = vel[o + 2]; t += f.velColor * clamp(Math.sqrt(sx2 * sx2 + sy2 * sy2 + sz2 * sz2) * 0.25, 0, 1); }
      const shade = Math.round(clamp(t, 0, 1) * (SHADES - 1));
      const slice = slices > 1 ? slices - 1 - Math.floor(dzn * (slices - 1e-6)) : 0;
      const g = a > 1.15 ? (a > 1.6 ? 2 : 1) : 0;
      let ae = a / GAIN_MUL[g]; if (ae > 1) ae = 1;
      const base = ((li * SHADES + shade) * GAINS + g) * ALPHAS;
      sx[i] = px; sy[i] = py; sp[i] = pxs; bk[i] = slice * NB + base + AIDX[(ae * 63 + 0.5) | 0]; m++;

      if (halo && halo[i]) {
        const h = n + i, ha = Math.min(1, a * haloAmt);
        if (ha > minA) { sx[h] = px; sy[h] = py; sp[h] = pxs * haloMul; bk[h] = slice * NB + BASE + base + AIDX[(ha * 63 + 0.5) | 0]; m++; } else bk[h] = -1;
      } else if (halo) bk[n + i] = -1;
      if (beamFn) {
        beamFn(i, pos[o], pos[o + 1], pos[o + 2], bOut);
        const b = n * 2 + i;
        if (bOut.k > 0.01) {
          const ba = Math.min(1, a * bOut.k * 1.25 / GAIN_MUL[g]), bs = Math.round(clamp(bOut.t, 0, 1) * (SHADES - 1));
          sx[b] = px; sy[b] = py; sp[b] = pxs; bk[b] = slice * NB + ((li * SHADES + bs) * GAINS + g) * ALPHAS + AIDX[(ba * 63 + 0.5) | 0]; m++;
        } else bk[b] = -1;
      } else bk[n * 2 + i] = -1;
    }
    stats.entries = m;
    if (!m) return stats;

    // counting sort of every entry by bucket key (slice-major: far slices first)
    const nbTotal = NB * slices;
    if (counts.length < nbTotal + 1) counts = new Uint32Array(nbTotal + 1);
    counts.fill(0, 0, nbTotal + 1);
    const total = n * 3;
    for (let i = 0; i < total; i++) { const b = bk[i]; if (b >= 0) counts[b]++; }
    let acc = 0;
    for (let q = 0; q < nbTotal; q++) { const c = counts[q]; counts[q] = acc; acc += c; }
    for (let i = 0; i < total; i++) { const b = bk[i]; if (b >= 0) ord[counts[b]++] = i; }

    let start = 0, groups = 0;
    ctx.imageSmoothingEnabled = true;
    for (let q = 0; q < nbTotal; q++) {
      const end = counts[q]; if (end <= start) continue;
      groups++;
      const kk = q % NB, isHalo = kk >= BASE, k2 = isHalo ? kk - BASE : kk;
      const ai = k2 % ALPHAS; let r = (k2 - ai) / ALPHAS; const g = r % GAINS; r = (r - g) / GAINS; const shade = r % SHADES, li = (r - shade) / SHADES;
      ctx.globalAlpha = ALPHA_LEVELS[ai];
      const kind = isHalo ? "soft" : kindMain;
      let fill = false, spr = null;
      for (let j = start; j < end; j++) {
        const i = ord[j], s = sp[i];
        if (kind === "square" || (!isHalo && s < 2.2 && kind !== "ring" && kind !== "spark")) {
          if (!fill) { ctx.fillStyle = css(f, li, shade, g); fill = true; }
          const w = s < 1.5 ? 1 : Math.round(s);
          ctx.fillRect(((sx[i] - w * 0.5 + 0.5) | 0), ((sy[i] - w * 0.5 + 0.5) | 0), w, w);
        } else {
          if (!spr) spr = sprite(f, kind, li, shade, g);
          ctx.drawImage(spr, sx[i] - s * 0.5, sy[i] - s * 0.5, s, s);
        }
      }
      start = end;
    }
    ctx.globalAlpha = 1;
    stats.drawn = m; stats.groups = groups;
    return stats;
  }
  return { draw, stats, dispose() { sprites.clear(); styles.clear(); cap = 0; sx = sy = sp = new Float32Array(0); bk = new Int32Array(0); ord = new Uint32Array(0); } };
}
