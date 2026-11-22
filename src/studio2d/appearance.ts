import type { AppearanceSettings } from "./appearanceTypes";

export interface AppearanceRuntime {
  /**
   * Call once per frame before drawing particles. Pass null (or a disabled config) to switch the
   * engine off for this frame. `formation` is the centre and radius of the particle formation.
   */
  begin(
    cfg: AppearanceSettings | null | undefined,
    width: number,
    height: number,
    dpr: number,
    timeMs: number,
    formation: { x: number; y: number; r: number },
    ptrX: number,
    ptrY: number,
    ptrOn: boolean,
    count: number,
  ): void;
  /** True while the engine draws the particles (otherwise the caller uses its normal renderer). */
  active(): boolean;
  /**
   * Queue / draw one particle. `index` must be stable (the particle's slot), `alpha` is the final
   * opacity the base renderer computed (fade, light, twinkle...), `size` the base radius in px.
   * `soft` marks an out-of-focus mote (bokeh).
   */
  draw(
    ctx: CanvasRenderingContext2D,
    index: number,
    x: number,
    y: number,
    vx: number,
    vy: number,
    alpha: number,
    color: string,
    size: number,
    soft: boolean,
  ): void;
  /** Flush batched micro particles and trails. Call once after the last draw of the frame. */
  end(ctx: CanvasRenderingContext2D): void;
}

/**
 * Particle Appearance Engine: how each particle is lit and drawn (cores, glow, halos, depth,
 * sparks, streaks), completely separate from where the particle is.
 *
 * IMPORTANT: this factory must stay fully self-contained (no references to module-level values).
 * The code export embeds it with `createAppearanceRuntime.toString()`, so the live preview and
 * the exported file run exactly the same rendering code.
 *
 * Design notes
 * - Every per-particle value (kind, size, brightness, opacity, depth, glow rank, phase...) is
 *   derived from a seeded hash of the particle slot, cached in typed arrays and rebuilt only when
 *   the settings change. Nothing is re-randomised per frame, so there is no flicker.
 * - Sub-pixel particles are batched into one fillRect run per (colour, opacity) bucket. Larger
 *   particles use cached sprites that are rendered at device resolution.
 * - Glow is selective: a stable rank decides which particles glow and a smooth ramp fades it in
 *   and out, so quality changes never pop.
 */
export function createAppearanceRuntime(): AppearanceRuntime {
  const TAU = Math.PI * 2;
  const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
  const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const hash = (i: number, salt: number) => {
    let h = (Math.imul(i + 1, 374761393) + Math.imul(salt + 1, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const makeCanvas = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  // Sine lookup table: drift and twinkle only need a smooth wave, not exact trigonometry.
  const SIN = new Float32Array(1024);
  for (let n = 0; n < 1024; n += 1) SIN[n] = Math.sin((n / 1024) * TAU);
  const sinq = (a: number) => SIN[(a * 162.97466) & 1023];

  /* ------------------------------------------------------------ style recipes */
  const STYLE_NAMES = ["Fine Dust", "Luminous", "Atmospheric", "Spark", "Starfield", "Energy", "Soft"];
  // radius, opacity, glow share, glow intensity, glow radius, twinkle, core profile, soft, velocity boost
  const RECIPES: number[][] = [
    [0.3, 0.85, 0, 0, 2, 0, 4, 0, 0],
    [0.55, 1, 1, 0.9, 4.2, 0.05, 0, 0, 0],
    [1.2, 0.42, 0, 0, 0, 0, 1, 1, 0],
    [0.52, 0.95, 0.7, 1, 3.4, 0.35, 0, 0, 0],
    [0.27, 0.9, 0.15, 0.6, 3, 0.45, 4, 0, 0],
    [0.6, 1, 1.3, 1.2, 4.4, 0.1, 0, 0, 0.6],
    [1, 0.55, 0, 0, 0, 0, 1, 1, 0],
  ];
  const PROFILE_NAMES = ["Hard Point", "Soft Point", "Tiny Disc", "Light Point", "Micro Dot"];
  const FALLOFF_NAMES = ["Linear", "Smooth", "Exponential", "Gaussian"];
  const DISTRIBUTION_NAMES = ["Uniform", "Natural", "Gaussian", "Clustered", "Sparse", "Dense", "Balanced", "Layered"];
  const QUALITY_NAMES = ["High", "Balanced", "Performance"];
  const MICRO_THRESHOLD = [1, 1.25, 1.6];
  const GLOW_SCALE = [1, 0.6, 0.15];
  const GLINT_CAP = [420, 180, 40];
  const TRAIL_SCALE = [1, 0.65, 0];
  const KIND_RADIUS = [0, 0.62, 1.5, 0.5];
  const KIND_BRIGHT = [1, 1.15, 0.7, 1.9];
  const KIND_OPACITY = [1, 0.95, 0.3, 1];
  const RADIUS_BUCKETS = 12;

  /* ------------------------------------------------------------------ state */
  let C: AppearanceSettings | null = null;
  let on = false;
  let W = 1;
  let H = 1;
  let dpr = 1;
  let T = 0;
  let ref = 1;
  let lastTime = 0;
  let avgDt = 0.016;
  let budget = 1;
  let fx = 0;
  let fy = 0;
  let fr = 1;
  let ptrX = -9999;
  let ptrY = -9999;
  let ptrOn = false;
  let offX = 0;
  let offY = 0;
  let spriteDpr = 0;
  let glintCount = 0;

  /* configuration derived from the settings */
  let recipe: number[] = RECIPES[1];
  let qTier = 1;
  let profileIdx = 0;
  let sharpB = 3;
  let falloffIdx = 1;
  let softB = 1;
  let microThr = 0.95;
  let glowRel = 1;
  let glowFixed = -1;
  let trailFixed = -1;
  let tintRgb = 0xbfe8ff;
  let sheenCos = 1;
  let sheenSin = 0;
  let glintCap = 180;
  // Hot-path copies of the settings (plain numbers are much cheaper to read than nested objects).
  let dOn = false;
  let dSizeK = 0;
  let dOpK = 0;
  let dBrK = 0;
  let driftK = 0;
  let rimK = 0;
  let hollowK = 0;
  let sheenK = 0;
  let sheenW2 = 1;
  let accFlick = 0;
  let accPulse = 0;
  let accGlint = 0;
  let accPtr = 0;
  let colVel = 0;
  let colInt = 1;
  let hueOn = false;
  let tintOn = false;
  let colorFast = true;
  let coreBr = 1;
  let coreOp = 1;
  let coreSz = 1;
  let microK = 1;
  let glowOn = true;
  let glowInt = 1;
  let glowRad = 3.2;
  let glowHalo = 0;
  let glowProb = 0.35;
  let glowThr = 0.2;
  let glowVelK = 0;
  let trOn = false;
  // per-frame values
  let parX = 0;
  let parY = 0;
  let fInv = 1;
  let sheenInv = 1;
  let sheenShift = 0;
  let minD = 1;

  /* per-particle data. Raw random numbers depend only on the slot and the seed; derived values on the settings. */
  let cap = 0;
  let builtN = 0;
  let rawSeed = -1;
  let rS = new Float32Array(0);
  let rB = new Float32Array(0);
  let rO = new Float32Array(0);
  let rK = new Float32Array(0);
  let rZ = new Float32Array(0);
  let rG = new Float32Array(0);
  let rP = new Float32Array(0);
  let rH = new Float32Array(0);
  let rQ = new Float32Array(0);
  let rV = new Float32Array(0);
  let kind = new Uint8Array(0);
  let sz = new Float32Array(0);
  let br = new Float32Array(0);
  let op = new Float32Array(0);
  let dz = new Float32Array(0);
  let gScore = new Float32Array(0);
  let gVar = new Float32Array(0);
  let hStep = new Int8Array(0);
  let derivedFor: AppearanceSettings | null = null;
  let derivedN = 0;

  /* ---------------------------------------------------------------- colour */
  const parseCache = new Map<string, number>();
  const parseColor = (str: string): number => {
    let v = parseCache.get(str);
    if (v !== undefined) return v;
    let r = 255;
    let g = 255;
    let b = 255;
    if (str.charCodeAt(0) === 35) {
      const n = Number.parseInt(str.slice(1), 16);
      r = (n >> 16) & 255;
      g = (n >> 8) & 255;
      b = n & 255;
    } else if (str.charCodeAt(0) === 104) {
      const m = str.match(/[\d.]+/g);
      if (m && m.length >= 3) {
        const h = (Number(m[0]) % 360) / 360;
        const s = Number(m[1]) / 100;
        const l = Number(m[2]) / 100;
        const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
        const p = 2 * l - q;
        const hue = (t: number) => {
          let u = t;
          if (u < 0) u += 1;
          if (u > 1) u -= 1;
          return u < 1 / 6 ? p + (q - p) * 6 * u : u < 0.5 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
        };
        r = Math.round(hue(h + 1 / 3) * 255);
        g = Math.round(hue(h) * 255);
        b = Math.round(hue(h - 1 / 3) * 255);
      }
    } else {
      const m = str.match(/\d+/g);
      if (m && m.length >= 3) {
        r = Number(m[0]);
        g = Number(m[1]);
        b = Number(m[2]);
      }
    }
    v = (r << 16) | (g << 8) | b;
    if (parseCache.size > 4096) parseCache.clear();
    parseCache.set(str, v);
    return v;
  };
  const mixRgb = (a: number, b: number, t: number) => {
    const ar = (a >> 16) & 255;
    const ag = (a >> 8) & 255;
    const ab = a & 255;
    const r = Math.round(ar + (((b >> 16) & 255) - ar) * t);
    const g = Math.round(ag + (((b >> 8) & 255) - ag) * t);
    const bl = Math.round(ab + ((b & 255) - ab) * t);
    return (r << 16) | (g << 8) | bl;
  };
  const hueRotate = (c: number, deg: number) => {
    const a = (deg * Math.PI) / 180;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const r = (c >> 16) & 255;
    const g = (c >> 8) & 255;
    const b = c & 255;
    const nr = r * (0.213 + cs * 0.787 - sn * 0.213) + g * (0.715 - cs * 0.715 - sn * 0.715) + b * (0.072 - cs * 0.072 + sn * 0.928);
    const ng = r * (0.213 - cs * 0.213 + sn * 0.143) + g * (0.715 + cs * 0.285 + sn * 0.14) + b * (0.072 - cs * 0.072 - sn * 0.283);
    const nb = r * (0.213 - cs * 0.213 - sn * 0.787) + g * (0.715 - cs * 0.715 + sn * 0.715) + b * (0.072 + cs * 0.928 + sn * 0.072);
    return (clamp(Math.round(nr), 0, 255) << 16) | (clamp(Math.round(ng), 0, 255) << 8) | clamp(Math.round(nb), 0, 255);
  };
  const colorCache = new Map<number, number>();
  /** Base colour -> final particle colour (colour response, hue variation, depth tint). */
  const finalColor = (base: number, step: number, tintLevel: number): number => {
    const key = (base * 5 + step + 2) * 4 + tintLevel;
    let v = colorCache.get(key);
    if (v !== undefined) return v;
    const col = C!.color;
    v = base;
    if (col.mode === "Tint") v = mixRgb(base, tintRgb, 0.9);
    else if (col.mode === "White") v = mixRgb(base, 0xffffff, 0.82);
    else if (col.mode === "Ice") v = mixRgb(base, 0xbfe6ff, 0.75);
    if (step !== 0 && col.hue > 0) v = hueRotate(v, step * col.hue * 22);
    if (tintLevel > 0 && col.depthTint > 0) v = mixRgb(v, col.mode === "Original" ? 0x5f86c8 : tintRgb, (tintLevel / 3) * col.depthTint * 0.55);
    if (colorCache.size > 6000) colorCache.clear();
    colorCache.set(key, v);
    return v;
  };
  const rgbaString = (c: number, a: number) => "rgba(" + ((c >> 16) & 255) + "," + ((c >> 8) & 255) + "," + (c & 255) + "," + a.toFixed(3) + ")";

  /* ----------------------------------------------------------------- sprites */
  const coreCache = new Map<number, HTMLCanvasElement>();
  const glowCache = new Map<number, HTMLCanvasElement>();
  const flareCache = new Map<number, HTMLCanvasElement>();

  const profileCurve = (profile: number, t: number, sharp: number): number => {
    if (profile === 1) {
      const w = 0.5 - 0.17 * sharp;
      return Math.exp(-(t / w) * (t / w)) * (1 - t * t * t * t);
    }
    if (profile === 2) return 0.92 * (t < 0.88 ? 1 : 1 - (t - 0.88) / 0.12);
    if (profile === 3) return Math.pow(1 - t, 1.5 + sharp * 1.3);
    const h = 0.6 + 0.38 * sharp;
    return t < h ? 1 : 1 - smooth((t - h) / (1 - h));
  };

  const coreSprite = (profile: number, sharp: number, rgb: number, ri: number): HTMLCanvasElement => {
    const key = ((rgb * 5 + profile) * 4 + sharp) * 16 + ri;
    let c = coreCache.get(key);
    if (c) return c;
    if (coreCache.size > 1500) coreCache.clear();
    const rb = 0.5 * Math.pow(2, ri / 2);
    const dim = Math.ceil(rb * 2 * dpr) + 4;
    c = makeCanvas(dim, dim);
    const g = c.getContext("2d");
    if (g) {
      const rd = Math.max(0.6, rb * dpr);
      const half = dim / 2;
      const grad = g.createRadialGradient(half, half, 0, half, half, rd + 0.8);
      const sh = sharp / 3;
      for (let s = 0; s <= 8; s += 1) {
        const t = s / 8;
        grad.addColorStop(t, rgbaString(rgb, clamp01(profileCurve(profile, t, sh))));
      }
      g.fillStyle = grad;
      g.fillRect(0, 0, dim, dim);
    }
    coreCache.set(key, c);
    return c;
  };

  const falloffCurve = (idx: number, t: number): number => {
    if (idx === 0) return 1 - t;
    if (idx === 2) return Math.exp(-4.5 * t) * (1 - t);
    if (idx === 3) return Math.exp(-(t / 0.42) * (t / 0.42)) * (1 - t * t * t);
    return smooth(1 - t);
  };

  const glowSprite = (rgb: number, fall: number, soft: number, level: number): HTMLCanvasElement => {
    const key = ((rgb * 4 + fall) * 4 + soft) * 3 + level;
    let c = glowCache.get(key);
    if (c) return c;
    if (glowCache.size > 1200) glowCache.clear();
    const dim = level === 0 ? 32 : level === 1 ? 64 : 128;
    c = makeCanvas(dim, dim);
    const g = c.getContext("2d");
    if (g) {
      const half = dim / 2;
      const grad = g.createRadialGradient(half, half, 0, half, half, half);
      const p = 0.7 + (soft / 3) * 0.9;
      for (let s = 0; s <= 12; s += 1) {
        const t = s / 12;
        grad.addColorStop(t, rgbaString(rgb, clamp01(falloffCurve(fall, Math.pow(t, p)))));
      }
      g.fillStyle = grad;
      g.fillRect(0, 0, dim, dim);
    }
    glowCache.set(key, c);
    return c;
  };

  const flareSprite = (rgb: number): HTMLCanvasElement => {
    let c = flareCache.get(rgb);
    if (c) return c;
    if (flareCache.size > 200) flareCache.clear();
    c = makeCanvas(64, 64);
    const g = c.getContext("2d");
    if (g) {
      g.translate(32, 32);
      const bright = mixRgb(rgb, 0xffffff, 0.6);
      for (let k = 0; k < 2; k += 1) {
        g.save();
        g.rotate((k * Math.PI) / 2);
        const gr = g.createLinearGradient(-32, 0, 32, 0);
        gr.addColorStop(0, rgbaString(bright, 0));
        gr.addColorStop(0.5, rgbaString(bright, 0.95));
        gr.addColorStop(1, rgbaString(bright, 0));
        g.fillStyle = gr;
        g.fillRect(-32, -0.9, 64, 1.8);
        g.restore();
      }
      const dot = g.createRadialGradient(0, 0, 0, 0, 0, 7);
      dot.addColorStop(0, rgbaString(0xffffff, 0.9));
      dot.addColorStop(1, rgbaString(bright, 0));
      g.fillStyle = dot;
      g.fillRect(-8, -8, 16, 16);
    }
    flareCache.set(rgb, c);
    return c;
  };

  /* -------------------------------------------------------- batched buckets */
  interface Bucket { s: string; n: number; a: Float32Array; wide: number }
  const dotBuckets = new Map<number, Bucket>();
  const dotActive: Bucket[] = [];
  const lineBuckets = new Map<number, Bucket>();
  const lineActive: Bucket[] = [];

  const bucketFor = (map: Map<number, Bucket>, list: Bucket[], key: number, q: number, lv: number, stride: number, wide: number): Bucket => {
    let b = map.get(key);
    if (!b) {
      // The colour string is only built when a bucket is first created, never per particle.
      b = { s: rgbaString(q3rgb(q), lv / QLEVELS), n: 0, a: new Float32Array(stride * 64), wide };
      map.set(key, b);
    }
    if (b.n === 0) list.push(b);
    return b;
  };
  const QLEVELS = 11;
  /** Quantise a colour to 3 bits per channel (batching key) and return the representative colour. */
  const q3 = (c: number) => {
    const r = Math.round((((c >> 16) & 255) / 255) * 7);
    const g = Math.round((((c >> 8) & 255) / 255) * 7);
    const b = Math.round(((c & 255) / 255) * 7);
    return (r << 6) | (g << 3) | b;
  };
  const q3rgb = (q: number) => {
    const r = Math.round((((q >> 6) & 7) / 7) * 255);
    const g = Math.round((((q >> 3) & 7) / 7) * 255);
    const b = Math.round(((q & 7) / 7) * 255);
    return (r << 16) | (g << 8) | b;
  };

  const pushDot = (rgb: number, alpha: number, x: number, y: number, d: number) => {
    const lv = Math.round(clamp01(alpha) * QLEVELS);
    if (lv < 1) return;
    const q = q3(rgb);
    const b = bucketFor(dotBuckets, dotActive, q * 16 + lv, q, lv, 3, 0);
    let a = b.a;
    const at = b.n * 3;
    if (at + 3 > a.length) {
      const grown = new Float32Array(a.length * 2);
      grown.set(a);
      b.a = grown;
      a = grown;
    }
    a[at] = x;
    a[at + 1] = y;
    a[at + 2] = d;
    b.n += 1;
  };

  const pushLine = (rgb: number, alpha: number, x1: number, y1: number, x2: number, y2: number, wide: number) => {
    const lv = Math.round(clamp01(alpha) * QLEVELS);
    if (lv < 1) return;
    const q = q3(rgb);
    const b = bucketFor(lineBuckets, lineActive, (q * 16 + lv) * 2 + wide, q, lv, 4, wide);
    let a = b.a;
    const at = b.n * 4;
    if (at + 4 > a.length) {
      const grown = new Float32Array(a.length * 2);
      grown.set(a);
      b.a = grown;
      a = grown;
    }
    a[at] = x1;
    a[at + 1] = y1;
    a[at + 2] = x2;
    a[at + 3] = y2;
    b.n += 1;
  };

  /* ----------------------------------------------------- per-particle values */
  const grow = (n: number) => {
    if (n <= cap) return;
    let next = Math.max(256, cap);
    while (next < n) next *= 2;
    const f = (old: Float32Array) => {
      const a = new Float32Array(next);
      a.set(old);
      return a;
    };
    rS = f(rS); rB = f(rB); rO = f(rO); rK = f(rK); rZ = f(rZ); rG = f(rG); rP = f(rP); rH = f(rH); rQ = f(rQ); rV = f(rV);
    sz = f(sz); br = f(br); op = f(op); dz = f(dz); gScore = f(gScore); gVar = f(gVar);
    const k = new Uint8Array(next);
    k.set(kind);
    kind = k;
    const h = new Int8Array(next);
    h.set(hStep);
    hStep = h;
    cap = next;
  };

  const buildRaw = (n: number, seed: number) => {
    if (seed !== rawSeed) {
      rawSeed = seed;
      builtN = 0;
    }
    const s = seed * 31;
    for (let i = builtN; i < n; i += 1) {
      rS[i] = hash(i, s + 201);
      rB[i] = hash(i, s + 202);
      rO[i] = hash(i, s + 203);
      rK[i] = hash(i, s + 204);
      rZ[i] = hash(i, s + 205);
      rG[i] = hash(i, s + 206);
      rP[i] = hash(i, s + 207);
      rH[i] = hash(i, s + 208);
      rQ[i] = hash(i, s + 209);
      rV[i] = hash(i, s + 210);
    }
    if (n > builtN) builtN = n;
  };

  const valueNoise = (x: number, salt: number) => {
    const i = Math.floor(x);
    const f = smooth(x - i);
    return hash(i, salt) * (1 - f) + hash(i + 1, salt) * f;
  };

  /** Shape the stable random numbers into a size / brightness / opacity factor around 1, for a distribution mode. */
  const distribute = (mode: number, u: number, v: number, i: number, z: number, salt: number): number => {
    switch (mode) {
      case 0: return 1;
      case 1: return 0.55 + 1.5 * u * u * u;
      case 2: {
        const g = Math.sqrt(-2 * Math.log(Math.max(u, 0.0001))) * Math.cos(v * TAU);
        return clamp(1 + 0.3 * g, 0.35, 2.2);
      }
      case 3: return 0.5 + 1.1 * smooth(valueNoise(i * 0.045, salt)) + (u - 0.5) * 0.25;
      case 4: return 0.45 + 1.7 * Math.pow(u, 6);
      case 5: return 0.85 + 0.3 * u;
      case 6: return 0.72 + 0.56 * u;
      default: return 0.62 + 0.8 * z + (u - 0.5) * 0.2;
    }
  };

  const derive = (cfg: AppearanceSettings, n: number) => {
    const mode = Math.max(0, DISTRIBUTION_NAMES.indexOf(cfg.distribution));
    const layers = cfg.depth.layers;
    const zPow = Math.pow(2, (0.5 - layers) * 2.4);
    let wCore = cfg.mix.core;
    let wGlow = cfg.mix.glow;
    let wAtm = cfg.mix.atmospheric;
    let wSpark = cfg.mix.spark;
    const sum0 = wCore + wGlow + wAtm + wSpark;
    if (sum0 <= 0) {
      wCore = 1;
      wGlow = 0;
      wAtm = 0;
      wSpark = 0;
    }
    for (let i = 0; i < n; i += 1) {
      const z = Math.pow(rZ[i], zPow);
      dz[i] = z;
      let c = wCore;
      let g = wGlow;
      let a = wAtm;
      let s = wSpark;
      if (mode === 7) {
        // Layered: far particles are mostly atmospheric, near ones glow and spark more often.
        if (z < 0.33) {
          a *= 2.4;
          c *= 0.85;
        } else if (z > 0.66) {
          g *= 1.7;
          s *= 1.6;
          a *= 0.4;
        }
      }
      const total = c + g + a + s;
      const u = rK[i] * total;
      kind[i] = u < c ? 0 : u < c + g ? 1 : u < c + g + a ? 2 : 3;
      const sizeFactor = distribute(mode, rS[i], rV[i], i, z, 11);
      sz[i] = clamp(1 + (sizeFactor - 1) * cfg.core.sizeVariation, 0.3, 2.4);
      const brightRaw = distribute(mode, rB[i], rV[i], i, z, 23) * 0.5 + sizeFactor * 0.5;
      br[i] = clamp(1 + (brightRaw - 1) * cfg.core.brightnessVariation, 0.25, 1.8);
      const opRaw = distribute(mode, rO[i], rV[i], i, z, 37);
      op[i] = clamp(1 + (opRaw - 1) * cfg.core.opacityVariation, 0.3, 1.25);
      // Glow rank: bright, near particles are more likely to glow (lower score = more likely).
      gScore[i] = clamp01(rG[i] * 0.6 + (1 - clamp01((br[i] - 0.25) / 1.3)) * 0.25 + (1 - z) * 0.15);
      gVar[i] = clamp(1 + (rQ[i] - 0.5) * cfg.glow.variation * 1.3, 0.4, 1.8);
      hStep[i] = rH[i] < 0.25 ? -1 : rH[i] > 0.75 ? 1 : 0;
    }
    derivedFor = cfg;
    derivedN = n;
  };

  /* ------------------------------------------------------------ configuration */
  const configure = (cfg: AppearanceSettings) => {
    C = cfg;
    const si = Math.max(0, STYLE_NAMES.indexOf(cfg.style));
    recipe = RECIPES[si];
    qTier = Math.max(0, QUALITY_NAMES.indexOf(cfg.quality));
    profileIdx = cfg.core.profile === "Auto" ? recipe[6] : Math.max(0, PROFILE_NAMES.indexOf(cfg.core.profile));
    sharpB = Math.round(clamp01(cfg.core.sharpness) * 3);
    falloffIdx = Math.max(0, FALLOFF_NAMES.indexOf(cfg.glow.falloff));
    softB = Math.round(clamp01(cfg.glow.softness) * 3);
    microThr = MICRO_THRESHOLD[qTier];
    glowRel = recipe[2];
    glowFixed = cfg.glow.color ? parseColor(cfg.glow.color) : -1;
    trailFixed = cfg.trails.color ? parseColor(cfg.trails.color) : -1;
    tintRgb = parseColor(cfg.color.tint);
    const ang = (cfg.light.sheenAngle * Math.PI) / 180;
    sheenCos = Math.cos(ang);
    sheenSin = Math.sin(ang);
    glintCap = GLINT_CAP[qTier];
    const dp = cfg.depth;
    dOn = dp.enabled;
    dSizeK = dp.amount * (0.3 + 0.5 * dp.perspective);
    dOpK = dp.amount * dp.opacity * 0.9;
    dBrK = dp.amount * dp.brightness * 0.9;
    rimK = cfg.light.rim;
    hollowK = cfg.light.hollow;
    sheenK = cfg.light.sheen;
    sheenW2 = 1 / (cfg.light.sheenWidth * cfg.light.sheenWidth);
    accFlick = cfg.accents.flicker;
    accPulse = cfg.accents.pulse;
    accGlint = cfg.accents.glints;
    accPtr = cfg.accents.pointerGlints;
    colVel = cfg.color.velocity;
    colInt = cfg.color.intensity;
    hueOn = cfg.color.hue > 0;
    tintOn = dp.enabled && cfg.color.depthTint > 0;
    colorFast = cfg.color.mode === "Original" && !hueOn && !tintOn;
    coreBr = cfg.core.brightness;
    coreOp = cfg.core.opacity;
    coreSz = cfg.core.size;
    microK = cfg.core.microScale;
    glowOn = cfg.glow.enabled;
    glowInt = cfg.glow.intensity;
    glowRad = cfg.glow.radius;
    glowHalo = cfg.glow.halo;
    glowProb = cfg.glow.probability;
    glowThr = cfg.glow.threshold;
    glowVelK = cfg.glow.velocity;
    trOn = cfg.trails.enabled && TRAIL_SCALE[qTier] > 0;
    colorCache.clear();
    derivedFor = null;
  };

  /* ------------------------------------------------------------------ frame */
  const begin = (
    cfg: AppearanceSettings | null | undefined,
    width: number,
    height: number,
    pixelRatio: number,
    timeMs: number,
    formation: { x: number; y: number; r: number },
    px: number,
    py: number,
    pointerOn: boolean,
    count: number,
  ) => {
    for (let i = 0; i < dotActive.length; i += 1) dotActive[i].n = 0;
    dotActive.length = 0;
    for (let i = 0; i < lineActive.length; i += 1) lineActive[i].n = 0;
    lineActive.length = 0;
    // Safe point to drop stale buckets: nothing is queued yet this frame.
    if (dotBuckets.size > 2500) dotBuckets.clear();
    if (lineBuckets.size > 2500) lineBuckets.clear();
    glintCount = 0;
    on = !!cfg && cfg.enabled;
    if (!on || !cfg) return;
    W = width;
    H = height;
    ref = clamp(Math.min(width, height) / 600, 0.5, 2.5);
    if (Math.abs(pixelRatio - spriteDpr) > 0.01) {
      spriteDpr = pixelRatio;
      dpr = Math.max(0.5, pixelRatio);
      coreCache.clear();
      glowCache.clear();
    }
    if (cfg !== C) configure(cfg);
    const n = Math.max(1, count);
    grow(n);
    buildRaw(n, cfg.seed);
    if (derivedFor !== cfg || derivedN < n) derive(cfg, n);
    T = timeMs * 0.001;
    ptrX = px;
    ptrY = py;
    ptrOn = pointerOn;
    fx = formation.x;
    fy = formation.y;
    fr = Math.max(1, formation.r);

    // Adaptive glow budget: eased, so the picture never jumps.
    const frame = clamp((timeMs - lastTime) / 1000, 0.001, 0.2);
    lastTime = timeMs;
    avgDt += (frame - avgDt) * 0.04;
    const target = cfg.adaptive ? clamp(1 - (avgDt - 0.019) / 0.02, 0.35, 1) : 1;
    budget += (target - budget) * 0.02;

    // Pointer parallax, smoothed.
    const tx = pointerOn ? px / W - 0.5 : 0;
    const ty = pointerOn ? py / H - 0.5 : 0;
    offX += (tx - offX) * 0.06;
    offY += (ty - offY) * 0.06;

    const parK = cfg.depth.parallax * 14 * ref * 2;
    parX = offX * parK;
    parY = offY * parK;
    driftK = cfg.depth.drift * 2.6 * ref;
    fInv = 1 / fr;
    sheenInv = 1 / (fr * 2);
    sheenShift = -T * cfg.light.sheenSpeed * 0.08 + 0.37;
    minD = 1 / dpr;
  };

  const active = () => on;

  /* ------------------------------------------------------------------- draw */
  const draw = (
    ctx: CanvasRenderingContext2D,
    i: number,
    x0: number,
    y0: number,
    vx: number,
    vy: number,
    alpha: number,
    color: string,
    size: number,
    softMote: boolean,
  ) => {
    if (!C || i >= derivedN) return;
    const k = softMote ? 2 : kind[i];
    const phase = rP[i] * TAU;

    // Depth cues. Offsets are render-only, small and zero-mean, so the formation keeps its shape.
    let x = x0;
    let y = y0;
    let z = 0.5;
    let zc = 0;
    let dSize = 1;
    let dOp = 1;
    let dBr = 1;
    if (dOn) {
      z = dz[i];
      zc = (z - 0.5) * 2;
      dSize = 1 + zc * dSizeK;
      if (dSize < 0.25) dSize = 0.25;
      dOp = clamp(1 + zc * dOpK, 0.08, 1.35);
      dBr = clamp(1 + zc * dBrK, 0.1, 1.5);
      x += parX * zc;
      y += parY * zc;
      if (driftK > 0) {
        const amp = driftK * (0.3 + z) * (k === 2 ? 1.6 : 1);
        x += sinq(T * (0.23 + rS[i] * 0.3) + phase) * amp;
        y += sinq(T * (0.19 + rB[i] * 0.3) + phase * 1.3 + 1.5708) * amp;
      }
    }

    // Formation lighting: rim, hollow centre and a sweeping sheen.
    let lf = 1;
    let lSize = 1;
    if (rimK > 0 || hollowK > 0) {
      const ddx = x - fx;
      const ddy = y - fy;
      const rr = Math.sqrt(ddx * ddx + ddy * ddy) * fInv;
      if (rimK > 0) {
        const e = smooth((rr - 0.76) / 0.24);
        lf *= 1 + rimK * 1.05 * e;
        lSize *= 1 + rimK * 0.22 * e;
      }
      if (hollowK > 0) lf *= 1 - hollowK * 0.9 * (1 - smooth((rr - 0.1) / 0.75));
    }
    if (sheenK > 0) {
      const s = (x * sheenCos + y * sheenSin) * sheenInv + sheenShift;
      const d = s - Math.floor(s) - 0.5;
      lf *= 1 + sheenK * 2.2 * Math.exp(-(d * d) * sheenW2);
    }

    const sp2 = vx * vx + vy * vy;
    const speed = sp2 > 0 ? Math.sqrt(sp2) : 0;
    const speedN = speed * 0.33 > 1 ? 1 : speed * 0.33;
    let accent = 1;
    if (k === 3) accent += accFlick * 0.9 * sinq(T * (0.9 + rV[i] * 2.1) + phase);
    else if (k === 0 && recipe[5] > 0) accent += recipe[5] * 0.6 * sinq(T * (0.9 + rV[i] * 2.1) + phase);
    if ((k === 1 || k === 3) && accPulse > 0) accent += accPulse * 0.45 * sinq(T * 1.1 + phase * 2.7);

    const inten = coreBr * br[i] * KIND_BRIGHT[k] * dBr * lf * accent * (1 + colVel * speedN * 1.3 + recipe[8] * speedN) * colInt;
    if (inten < 0.02) return;
    const aEff = alpha * (k === 0 ? recipe[1] : KIND_OPACITY[k]) * op[i] * dOp * coreOp * (softMote ? 0.5 : 1);
    if (aEff < 0.01) return;
    const aCore = aEff * (inten > 1 ? 1 : inten);
    const over = inten > 1 ? inten - 1 : 0;

    let r = size * (k === 0 ? recipe[0] : KIND_RADIUS[k]) * coreSz * sz[i] * dSize * lSize * (softMote ? 1.8 : 1);
    if (r < 0.08) r = 0.08;

    const baseRgb = parseColor(color);
    const col = colorFast ? baseRgb : finalColor(baseRgb, hueOn ? hStep[i] : 0, tintOn ? Math.min(3, Math.round((1 - z) * 3)) : 0);

    /* ---- core --------------------------------------------------------- */
    if (k === 2) {
      // Atmospheric: a soft, faint sprite only. It never competes with the sharp particles.
      const R = Math.max(r * 2.6, 1.6);
      const dev = R * 2 * dpr;
      ctx.globalAlpha = Math.min(1, aEff * Math.min(1.4, inten) * 0.85);
      ctx.drawImage(glowSprite(col, 3, 2, dev <= 28 ? 0 : dev <= 56 ? 1 : 2), x - R, y - R, R * 2, R * 2);
    } else {
      const profile = k === 0 ? profileIdx : profileIdx === 4 ? 0 : profileIdx;
      if ((k === 0 && profile === 4) || r < microThr) {
        const d = r * 2 * microK;
        let dd = d;
        let a = aCore;
        if (d < minD) {
          dd = minD;
          const rel = d * dpr;
          a *= rel * rel < 0.12 ? 0.12 : rel * rel;
        }
        pushDot(col, a, x - dd / 2, y - dd / 2, dd);
      } else {
        const ri = clamp(Math.round(Math.log(r * 2) * 2.885390081777927), 0, RADIUS_BUCKETS - 1);
        const sprite = coreSprite(profile, sharpB, col, ri);
        const dimCss = (sprite.width / dpr) * (r / (0.5 * Math.pow(2, ri / 2)));
        ctx.globalAlpha = aCore > 1 ? 1 : aCore;
        ctx.drawImage(sprite, x - dimCss / 2, y - dimCss / 2, dimCss, dimCss);
      }
      if (over > 0.02) {
        // Hot core: very bright particles get a small white centre so they stay crisp, never blurry.
        const wd = Math.max(minD, r * 1.1);
        pushDot(0xffffff, Math.min(0.8, over * 0.3) * aEff, x - wd / 2, y - wd / 2, wd);
      }
    }

    /* ---- glow and halo ------------------------------------------------ */
    if (k !== 2) {
      if (glowOn) {
        let gf = 0;
        if (k !== 0) {
          gf = 1;
        } else if (glowRel > 0) {
          const p = glowProb * glowRel * GLOW_SCALE[qTier] * budget;
          const score = gScore[i] - glowVelK * speedN * 0.35;
          gf = (p - score) / 0.12;
          if (gf > 0) {
            gf = (gf > 1 ? 1 : gf) * smooth((inten - glowThr) / 0.25);
          }
        }
        if (gf > 0.03) {
          let gR = r * glowRad * (k === 0 ? recipe[4] / 3.2 : k === 3 ? 0.9 : 1.15) * gVar[i];
          if (gR < r * 1.6) gR = r * 1.6;
          if (gR > 48 * ref) gR = 48 * ref;
          const gcol = glowFixed >= 0 ? glowFixed : col;
          const dev = gR * 2 * dpr;
          const ga = aEff * glowInt * (k === 0 ? recipe[3] : k === 3 ? 1.15 : 0.95) * gf * 0.42 * (inten > 1.6 ? 1.6 : inten);
          ctx.globalAlpha = ga > 1 ? 1 : ga;
          ctx.drawImage(glowSprite(gcol, falloffIdx, softB, dev <= 28 ? 0 : dev <= 56 ? 1 : 2), x - gR, y - gR, gR * 2, gR * 2);
          if (qTier === 0 && glowHalo > 0 && gf > 0.5 && (k !== 0 || inten > 1.35) && budget > 0.7) {
            const hR = Math.min(gR * 2.6, 70 * ref);
            ctx.globalAlpha = Math.min(1, ga * glowHalo * 0.3);
            ctx.drawImage(glowSprite(gcol, 3, 3, 2), x - hR, y - hR, hR * 2, hR * 2);
          }
        }
      } else if (k === 1) {
        // Glow switched off: soft particles still read as slightly larger and softer points.
        const R = Math.max(r * 2.2, 1.4);
        ctx.globalAlpha = Math.min(1, aEff * 0.5);
        ctx.drawImage(glowSprite(col, 3, 2, 0), x - R, y - R, R * 2, R * 2);
      }

      /* ---- glints --------------------------------------------------------- */
      if (glintCount < glintCap * (budget + 0.25 > 1 ? 1 : budget + 0.25)) {
        const gq = rQ[i];
        let strength = 0;
        if (k === 3 ? gq < 0.35 + accGlint * 0.4 : gq < accGlint * 0.035) {
          const tw = sinq(T * (0.9 + rV[i] * 2.1) + phase);
          if (tw > 0.86) strength = (tw - 0.86) / 0.14;
        }
        if (accPtr > 0 && ptrOn && gq < 0.12 + accPtr * 0.25) {
          const ddx = x - ptrX;
          const ddy = y - ptrY;
          const reach = 120 * ref;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < reach * reach) {
            const pc = accPtr * (1 - Math.sqrt(d2) / reach);
            const f = T * 1.3 + rV[i] * 5.1;
            if (f - Math.floor(f) < pc * 0.22 && strength < 0.85) strength = 0.85;
          }
        }
        if (strength > 0.04) {
          const fl = Math.min(Math.max(r * (9 + 10 * accGlint), 5), 46 * ref);
          ctx.globalAlpha = Math.min(0.9, strength * aEff * 0.9 * (inten > 1.3 ? 1.3 : inten));
          ctx.drawImage(flareSprite(col), x - fl, y - fl, fl * 2, fl * 2);
          glintCount += 1;
        }
      }

      /* ---- velocity streaks ---------------------------------------------- */
      if (trOn && speed > 0.3) {
        const trails = C.trails;
        const frames = (2 + 10 * trails.length) * TRAIL_SCALE[qTier] * (budget > 0.5 ? budget : 0.5);
        let len = trails.velocity ? speed * frames : frames * 1.5;
        const maxLen = 70 * ref;
        if (len > maxLen) len = maxLen;
        const inv = 1 / speed;
        const tx = x - vx * inv * len;
        const ty = y - vy * inv * len;
        const mx = x - vx * inv * len * 0.5;
        const my = y - vy * inv * len * 0.5;
        const ta = aEff * trails.opacity * trails.intensity * Math.min(1, (speed - 0.3) * 0.5);
        const tcol = trailFixed >= 0 ? trailFixed : col;
        pushLine(tcol, ta, x, y, mx, my, 0);
        pushLine(tcol, ta * (1 - trails.fade * 0.85), mx, my, tx, ty, 0);
        if (trails.softness > 0.2) pushLine(tcol, ta * trails.softness * 0.3, x, y, tx, ty, 1);
      }
    }
  };

  /* ----------------------------------------------------------------- flush */
  const end = (ctx: CanvasRenderingContext2D) => {
    if (!on || !C) return;
    const previousOp = ctx.globalCompositeOperation;
    const trails = C.trails;
    if (lineActive.length > 0) {
      ctx.globalCompositeOperation = trails.blend === "Add" ? "lighter" : "source-over";
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      const w = trails.width;
      for (let n = 0; n < lineActive.length; n += 1) {
        const b = lineActive[n];
        // Even-numbered keys are the sharp streaks, odd ones the wide soft underlay.
        ctx.strokeStyle = b.s;
        ctx.lineWidth = b.wide ? w * (2.2 + 2 * trails.softness) : w;
        ctx.beginPath();
        const a = b.a;
        for (let j = 0; j < b.n; j += 1) {
          ctx.moveTo(a[j * 4], a[j * 4 + 1]);
          ctx.lineTo(a[j * 4 + 2], a[j * 4 + 3]);
        }
        ctx.stroke();
      }
      ctx.lineCap = "butt";
    }
    if (dotActive.length > 0) {
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = 1;
      for (let n = 0; n < dotActive.length; n += 1) {
        const b = dotActive[n];
        ctx.fillStyle = b.s;
        const a = b.a;
        for (let j = 0; j < b.n; j += 1) ctx.fillRect(a[j * 3], a[j * 3 + 1], a[j * 3 + 2], a[j * 3 + 2]);
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = previousOp;
  };

  return { begin, active, draw, end };
}
