import type { AppearanceSettings } from "./appearanceTypes";

/** Summary of the silhouette analysis (used by tests and diagnostics). */
export interface StructureInfo {
  ready: boolean;
  cells: number;
  coverage: number;
  /** Half thickness of the formation in px. */
  inner: number;
  centerX: number;
  centerY: number;
  radius: number;
  fillPoints: number;
  analyses: number;
}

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
  /** Flush batched micro particles, strands, fill points and trails. Call once after the last draw of the frame. */
  end(ctx: CanvasRenderingContext2D): void;
  /** Diagnostics about the silhouette analysis. */
  inspect(): StructureInfo;
}

/**
 * Particle Appearance Engine: how each particle is lit and drawn (cores, glow, halos, depth,
 * sparks, streaks, strands, petals), completely separate from where the particle is.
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
 * - Structure engine: the positions of the particles drawn in the previous frames are rasterised on
 *   a coarse canvas-anchored grid every few frames. From that grid the engine derives the filled
 *   silhouette (outline-only shapes are closed and filled), a signed edge distance, outward normals,
 *   the local particle colour / opacity and an animated flow field. Every structure feature (edge
 *   light, interior patterns, colour ramps, strands, edge emission, interior fill, waves, reveals)
 *   reads those fields, so it works the same for a library shape, an imported SVG, a designer shape,
 *   a generator or a plain circle. Companion particles are always derived from real particles (or
 *   anchored to a lattice), so nothing pops and everything follows the formation.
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

  // Tileable value-noise table for the flow field, patterns and ramps (bilinear, smooth).
  const NZT = new Float32Array(64 * 64);
  for (let n = 0; n < 4096; n += 1) NZT[n] = hash(n, 9001);
  const nz = (x: number, y: number) => {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    let fx = x - xf;
    let fy = y - yf;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = xf & 63;
    const y0 = yf & 63;
    const x1 = (x0 + 1) & 63;
    const y1 = (y0 + 1) & 63;
    const a = NZT[y0 * 64 + x0];
    const b = NZT[y0 * 64 + x1];
    const c = NZT[y1 * 64 + x0];
    const d = NZT[y1 * 64 + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };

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
  const FORM_NAMES = ["Dot", "Strand", "Streak", "Petal", "Ring", "Cross", "Star", "Diamond"];
  const ALIGN_NAMES = ["Flow", "Edge", "Velocity", "Random"];
  const PATTERN_NAMES = ["None", "Contours", "Radial Fans", "Lattice", "Hex Mesh", "Veins"];
  const RAMP_NAMES = ["Off", "Edge to Core", "Axis", "Radial", "Angle", "Noise"];
  const EMIT_NAMES = ["Wisp", "Dust", "Petal", "Spark"];
  const FILL_NAMES = ["Jitter", "Square", "Hex", "Polar"];
  const WAVE_NAMES = ["Off", "Sweep", "Radial", "Contour", "Noise"];
  const REVEAL_NAMES = ["Off", "Sweep", "Radial", "Edge In", "Dissolve"];
  const MICRO_THRESHOLD = [1, 1.25, 1.6];
  const GLOW_SCALE = [1, 0.6, 0.15];
  const GLINT_CAP = [420, 180, 40];
  const TRAIL_SCALE = [1, 0.65, 0];
  const KIND_RADIUS = [0, 0.62, 1.5, 0.5];
  const KIND_BRIGHT = [1, 1.15, 0.7, 1.9];
  const KIND_OPACITY = [1, 0.95, 0.3, 1];
  const RADIUS_BUCKETS = 12;
  const INF = 60000;
  const FILL_CAP = 16000;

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
  // Base transform of the target context, captured once per frame (petals and rotated forms compose with it).
  let bA = 1;
  let bB = 0;
  let bC = 0;
  let bD = 1;
  let bE = 0;
  let bF = 0;
  let baseKnown = false;

  /* configuration derived from the settings */
  let recipe: number[] = RECIPES[1];
  let qTier = 1;
  let qb = 3;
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

  /* structure configuration */
  let formIdx = 0;
  let formOn = false;
  let formShare = 1;
  let formLen = 1;
  let formWidth = 0.9;
  let formCurl = 0.6;
  let formTaper = 0.6;
  let formAspect = 0.55;
  let formSpin = 0.6;
  let formAlign = 0;
  let formGlow = 0.35;
  let formSize = 1;
  let stOn = false;
  let useGrid = false;
  let stShape = true;
  let stDetail = 0.5;
  let edgeGlowK = 0;
  let edgeW = 0.2;
  let edgeColor = -1;
  let edgeColorAmt = 0.6;
  let edgeSerr = 0;
  let edgeSerrF = 0.1;
  let edgeSizeK = 0.25;
  let inDim = 0;
  let inPat = 0;
  let inScale = 0.5;
  let inStr = 0.5;
  let inCos = 1;
  let inSin = 0;
  let inWarp = 0.3;
  let fwT = 0;
  let fwO = 0;
  let fwK = 0;
  let fwS = 0;
  let fwR = 0;
  let fwD = 0;
  let fwCos = 1;
  let fwSin = 0;
  let fwScale = 0.5;
  let fwSpeed = 0.3;
  let fwTurb = 0.4;
  let fwLocal = 0.5;
  let rampMode = 0;
  let rampBlend = 0.85;
  let rampShift = 0;
  let rampScale = 1;
  let rampSpeed = 0;
  let rampVar = 0.12;
  let rampCos = 1;
  let rampSin = 0;
  let rampSpan = 0.8;
  let rampFold = false;
  const rampLut = new Int32Array(64);
  let emAmount = 0;
  let emKind = 0;
  let emReach = 0.45;
  let emSpeed = 0.5;
  let emCurl = 0.5;
  let emSize = 1;
  let emOp = 0.8;
  let emCount = 1;
  let flAmount = 0;
  let flStyle = 0;
  let flSize = 1;
  let flBright = 0.8;
  let flTwinkle = 0.3;
  let flEdgeFade = 0.5;
  let flCos = 1;
  let flSin = 0;
  let wvMode = 0;
  let wvStr = 0.5;
  let wvSpeed = 0.5;
  let wvWidth = 0.2;
  let wvCycles = 1;
  let rvMode = 0;
  let rvTime = 4;
  let rvHold = 1.5;
  let rvSoft = 0.2;
  let anCos = 1;
  let anSin = 0;
  let rvTheta = 1;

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
  let rF = new Float32Array(0);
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
  // positions / colours of the previous frame, rasterised by the structure analysis
  let px = new Float32Array(0);
  let py = new Float32Array(0);
  let pa = new Float32Array(0);
  let pc = new Int32Array(0);
  let drawnMax = 0;
  let drawnCount = 0;
  let prevDrawn = 0;
  let haveFrame = false;

  /* silhouette grid (anchored to the canvas, so it never shifts) */
  let gW = 0;
  let gH = 0;
  let gCell = 8;
  let gInv = 0.125;
  let gReady = false;
  let stReady = false;
  let gridDirty = true;
  let fieldDirty = true;
  let fieldInit = false;
  let fieldPhase = 0;
  let anCounter = 0;
  let analyses = 0;
  let occ = new Uint16Array(0);
  let aSum = new Float32Array(0);
  let rSum = new Float32Array(0);
  let gSum = new Float32Array(0);
  let bSum = new Float32Array(0);
  let msk = new Uint8Array(0);
  let tmp = new Uint8Array(0);
  let dIn = new Uint16Array(0);
  let dOut = new Uint16Array(0);
  let dSrc = new Uint16Array(0);
  let srcI = new Int32Array(0);
  let eArr = new Float32Array(0);
  let eTmp = new Float32Array(0);
  let gnx = new Float32Array(0);
  let gny = new Float32Array(0);
  let nxT = new Float32Array(0);
  let nyT = new Float32Array(0);
  let ffx = new Float32Array(0);
  let ffy = new Float32Array(0);
  let cellCol = new Int32Array(0);
  let cellAl = new Float32Array(0);
  let queue = new Int32Array(0);
  let shCx = 0;
  let shCy = 0;
  let shR = 1;
  let shW = 1;
  let shH = 1;
  let inR = 10;
  let insideCells = 0;
  let coverage = 0;
  let nfF = 0.01;
  let patSp = 12;
  let patF = 0.02;
  let fanK = 12;
  let rampNf = 0.01;
  let rHalf = 1;
  const fillX = new Float32Array(FILL_CAP);
  const fillY = new Float32Array(FILL_CAP);
  const fillH = new Float32Array(FILL_CAP);
  let fillN = 0;

  /* scratch outputs (module-level so the hot paths never allocate) */
  let sE = 0;
  let sNx = 0;
  let sNy = 0;
  let sNm = 0;
  let sFx = 0;
  let sFy = 0;
  let aA = 1;
  let aI = 1;
  let aSz = 1;
  let dirX = 1;
  let dirY = 0;
  let trEx1 = 0;
  let trEy1 = 0;
  let trEx2 = 0;
  let trEy2 = 0;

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
  const q16c = (v: number) => {
    const q = ((v + 8) >> 4) << 4;
    return q > 255 ? 255 : q;
  };
  /** Quantise to 16 levels per channel so ramp colours reuse the same sprites. */
  const q16 = (c: number) => (q16c((c >> 16) & 255) << 16) | (q16c((c >> 8) & 255) << 8) | q16c(c & 255);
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
  const petalCache = new Map<number, HTMLCanvasElement>();
  const shapeCache = new Map<number, HTMLCanvasElement>();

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

  /** Soft elliptical petal / confetti disc (drawn through a transform so it can flip and rotate). */
  const petalSprite = (rgb: number): HTMLCanvasElement => {
    let c = petalCache.get(rgb);
    if (c) return c;
    if (petalCache.size > 400) petalCache.clear();
    c = makeCanvas(40, 40);
    const g = c.getContext("2d");
    if (g) {
      const hot = mixRgb(rgb, 0xffffff, 0.45);
      const grad = g.createRadialGradient(20, 20, 0, 20, 20, 19);
      grad.addColorStop(0, rgbaString(hot, 0.95));
      grad.addColorStop(0.55, rgbaString(rgb, 0.92));
      grad.addColorStop(0.88, rgbaString(rgb, 0.7));
      grad.addColorStop(1, rgbaString(rgb, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 40, 40);
    }
    petalCache.set(rgb, c);
    return c;
  };

  /** Ring, cross, star and diamond particle sprites (form index 4-7). */
  const shapeSprite = (form: number, rgb: number): HTMLCanvasElement => {
    const key = rgb * 8 + form;
    let c = shapeCache.get(key);
    if (c) return c;
    if (shapeCache.size > 600) shapeCache.clear();
    c = makeCanvas(40, 40);
    const g = c.getContext("2d");
    if (g) {
      const col = rgbaString(rgb, 1);
      g.fillStyle = col;
      g.strokeStyle = col;
      g.shadowColor = rgbaString(rgb, 0.8);
      g.shadowBlur = 3;
      if (form === 4) {
        g.lineWidth = 4.5;
        g.beginPath();
        g.arc(20, 20, 13.5, 0, TAU);
        g.stroke();
      } else if (form === 5) {
        g.fillRect(17.5, 4, 5, 32);
        g.fillRect(4, 17.5, 32, 5);
      } else if (form === 6) {
        g.beginPath();
        g.moveTo(20, 2);
        g.lineTo(24, 16);
        g.lineTo(38, 20);
        g.lineTo(24, 24);
        g.lineTo(20, 38);
        g.lineTo(16, 24);
        g.lineTo(2, 20);
        g.lineTo(16, 16);
        g.closePath();
        g.fill();
      } else {
        g.beginPath();
        g.moveTo(20, 3);
        g.lineTo(35, 20);
        g.lineTo(20, 37);
        g.lineTo(5, 20);
        g.closePath();
        g.fill();
      }
    }
    shapeCache.set(key, c);
    return c;
  };

  /* -------------------------------------------------------- batched buckets */
  // kind: 0 sharp trail, 1 wide trail underlay, 2 strand, 3 strand underlay
  interface Bucket { s: string; n: number; a: Float32Array; kind: number }
  const dotBuckets = new Map<number, Bucket>();
  const dotActive: Bucket[] = [];
  const lineBuckets = new Map<number, Bucket>();
  const lineActive: Bucket[] = [];
  const QLEVELS = 11;
  /** Quantise a colour to `qb` bits per channel (batching key) and return the representative colour. */
  const q3 = (c: number) => {
    const m = (1 << qb) - 1;
    const r = Math.round((((c >> 16) & 255) / 255) * m);
    const g = Math.round((((c >> 8) & 255) / 255) * m);
    const b = Math.round(((c & 255) / 255) * m);
    return (r << (2 * qb)) | (g << qb) | b;
  };
  const q3rgb = (q: number) => {
    const m = (1 << qb) - 1;
    const r = Math.round((((q >> (2 * qb)) & m) / m) * 255);
    const g = Math.round((((q >> qb) & m) / m) * 255);
    const b = Math.round(((q & m) / m) * 255);
    return (r << 16) | (g << 8) | b;
  };

  const bucketFor = (map: Map<number, Bucket>, list: Bucket[], key: number, q: number, lv: number, stride: number, bKind: number): Bucket => {
    let b = map.get(key);
    if (!b) {
      // The colour string is only built when a bucket is first created, never per particle.
      b = { s: rgbaString(q3rgb(q), lv / QLEVELS), n: 0, a: new Float32Array(stride * 64), kind: bKind };
      map.set(key, b);
    }
    if (b.n === 0) list.push(b);
    return b;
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

  const pushLine = (rgb: number, alpha: number, x1: number, y1: number, x2: number, y2: number, lineKind: number) => {
    const lv = Math.round(clamp01(alpha) * QLEVELS);
    if (lv < 1) return;
    const q = q3(rgb);
    const b = bucketFor(lineBuckets, lineActive, (q * 16 + lv) * 4 + lineKind, q, lv, 4, lineKind);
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

  /** A sub-pixel safe dot: tiny dots keep their visibility through a floor on the size and a falling opacity. */
  const microDot = (rgb: number, a: number, x: number, y: number, d: number) => {
    let dd = d;
    let aa = a;
    if (d < minD) {
      dd = minD;
      const rel = d * dpr;
      aa *= rel * rel < 0.12 ? 0.12 : rel * rel;
    }
    pushDot(rgb, aa, x - dd / 2, y - dd / 2, dd);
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
    rS = f(rS); rB = f(rB); rO = f(rO); rK = f(rK); rZ = f(rZ); rG = f(rG); rP = f(rP); rH = f(rH); rQ = f(rQ); rV = f(rV); rF = f(rF);
    sz = f(sz); br = f(br); op = f(op); dz = f(dz); gScore = f(gScore); gVar = f(gVar);
    px = f(px); py = f(py); pa = f(pa);
    const k = new Uint8Array(next);
    k.set(kind);
    kind = k;
    const h = new Int8Array(next);
    h.set(hStep);
    hStep = h;
    const pcc = new Int32Array(next);
    pcc.set(pc);
    pc = pcc;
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
      rF[i] = hash(i, s + 211);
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
  const buildRampLut = (stops: string[]) => {
    const list: number[] = [];
    for (let i = 0; i < stops.length; i += 1) list.push(parseColor(stops[i]));
    if (list.length < 2) list.push(0xffffff, 0xffffff);
    for (let i = 0; i < 64; i += 1) {
      const pos = (i / 63) * (list.length - 1);
      const a = Math.floor(pos);
      const b = Math.min(list.length - 1, a + 1);
      rampLut[i] = mixRgb(list[a], list[b], pos - a);
    }
  };

  const configure = (cfg: AppearanceSettings) => {
    C = cfg;
    const si = Math.max(0, STYLE_NAMES.indexOf(cfg.style));
    recipe = RECIPES[si];
    qTier = Math.max(0, QUALITY_NAMES.indexOf(cfg.quality));
    qb = qTier === 0 ? 4 : 3;
    dotBuckets.clear();
    lineBuckets.clear();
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

    // ---- structure upgrade (older projects have neither group: everything stays off)
    const fm = cfg.form;
    formIdx = fm ? Math.max(0, FORM_NAMES.indexOf(fm.kind)) : 0;
    formOn = formIdx > 0;
    if (fm) {
      formShare = fm.share;
      formLen = fm.length;
      formWidth = fm.width;
      formCurl = fm.curl;
      formTaper = fm.taper;
      formAspect = fm.aspect;
      formSpin = fm.spin;
      formAlign = Math.max(0, ALIGN_NAMES.indexOf(fm.align));
      formGlow = fm.glow;
      formSize = fm.size;
    }
    const st = cfg.structure;
    const hasSt = !!st && !!st.edge && !!st.interior && !!st.flow && !!st.ramp && !!st.emission && !!st.fill && !!st.anim;
    stOn = hasSt && st.enabled === true;
    // Strands and petals that follow the flow field need the silhouette grid even when the other features are off.
    useGrid = hasSt && (stOn || (formOn && formIdx <= 3 && formAlign === 0));
    if (hasSt) {
      stShape = st.shapeAware;
      stDetail = st.detail;
      const eg = st.edge;
      edgeGlowK = stOn ? eg.glow : 0;
      edgeW = eg.width;
      edgeColor = stOn && eg.color ? parseColor(eg.color) : -1;
      edgeColorAmt = eg.colorAmount;
      edgeSerr = stOn ? eg.serration : 0;
      edgeSizeK = stOn ? eg.size : 0;
      const it = st.interior;
      inDim = stOn ? it.dim : 0;
      inPat = stOn ? Math.max(0, PATTERN_NAMES.indexOf(it.pattern)) : 0;
      inScale = it.scale;
      inStr = it.strength;
      inCos = Math.cos((it.angle * Math.PI) / 180);
      inSin = Math.sin((it.angle * Math.PI) / 180);
      inWarp = it.warp;
      const fw = st.flow;
      fwT = fw.contour;
      fwO = fw.outward;
      fwK = fw.curl;
      fwS = fw.swirl;
      fwR = fw.radial;
      fwD = fw.directional;
      fwCos = Math.cos((fw.angle * Math.PI) / 180);
      fwSin = Math.sin((fw.angle * Math.PI) / 180);
      fwScale = fw.scale;
      fwSpeed = fw.speed;
      fwTurb = fw.turbulence;
      fwLocal = fw.localize;
      const rp = st.ramp;
      rampMode = stOn ? Math.max(0, RAMP_NAMES.indexOf(rp.mode)) : 0;
      rampBlend = rp.blend;
      rampShift = rp.shift;
      rampScale = rp.scale;
      rampSpeed = rp.speed;
      rampVar = rp.variation;
      rampCos = Math.cos((rp.angle * Math.PI) / 180);
      rampSin = Math.sin((rp.angle * Math.PI) / 180);
      rampSpan = rp.span;
      rampFold = rp.scale > 1.001 || rp.speed > 0;
      buildRampLut(rp.stops);
      const em = st.emission;
      emAmount = stOn ? em.amount : 0;
      emKind = Math.max(0, EMIT_NAMES.indexOf(em.kind));
      emReach = em.reach;
      emSpeed = em.speed;
      emCurl = em.curl;
      emSize = em.size;
      emOp = em.opacity;
      emCount = em.count;
      const fl = st.fill;
      flAmount = stOn ? fl.amount : 0;
      flStyle = Math.max(0, FILL_NAMES.indexOf(fl.style));
      flSize = fl.size;
      flBright = fl.brightness;
      flTwinkle = fl.twinkle;
      flEdgeFade = fl.edgeFade;
      flCos = Math.cos((fl.angle * Math.PI) / 180);
      flSin = Math.sin((fl.angle * Math.PI) / 180);
      const an = st.anim;
      wvMode = stOn ? Math.max(0, WAVE_NAMES.indexOf(an.waveMode)) : 0;
      wvStr = an.waveStrength;
      wvSpeed = an.waveSpeed;
      wvWidth = an.waveWidth;
      wvCycles = an.waveCycles;
      rvMode = stOn ? Math.max(0, REVEAL_NAMES.indexOf(an.revealMode)) : 0;
      rvTime = an.revealTime;
      rvHold = an.revealHold;
      rvSoft = an.revealSoft;
      anCos = Math.cos((an.angle * Math.PI) / 180);
      anSin = Math.sin((an.angle * Math.PI) / 180);
    } else {
      edgeGlowK = 0; edgeColor = -1; edgeSerr = 0; edgeSizeK = 0; inDim = 0; inPat = 0; rampMode = 0;
      emAmount = 0; flAmount = 0; wvMode = 0; rvMode = 0;
    }
    colorCache.clear();
    derivedFor = null;
    gridDirty = true;
    fieldDirty = true;
    fillN = 0;
  };

  /* ------------------------------------------------------ silhouette analysis */
  const ensureGrid = () => {
    let cell = Math.min(W, H) / (56 + 96 * stDetail);
    const minCell = Math.sqrt((W * H) / 20000);
    if (cell < minCell) cell = minCell;
    if (cell < 2) cell = 2;
    const w = Math.max(8, Math.ceil(W / cell));
    const h = Math.max(8, Math.ceil(H / cell));
    if (w === gW && h === gH && Math.abs(cell - gCell) < 1e-4) return;
    gW = w;
    gH = h;
    gCell = cell;
    gInv = 1 / cell;
    const N = w * h;
    occ = new Uint16Array(N);
    aSum = new Float32Array(N);
    rSum = new Float32Array(N);
    gSum = new Float32Array(N);
    bSum = new Float32Array(N);
    msk = new Uint8Array(N);
    tmp = new Uint8Array(N);
    dIn = new Uint16Array(N);
    dOut = new Uint16Array(N);
    dSrc = new Uint16Array(N);
    srcI = new Int32Array(N);
    eArr = new Float32Array(N);
    eTmp = new Float32Array(N);
    gnx = new Float32Array(N);
    gny = new Float32Array(N);
    nxT = new Float32Array(N);
    nyT = new Float32Array(N);
    ffx = new Float32Array(N);
    ffy = new Float32Array(N);
    cellCol = new Int32Array(N);
    cellAl = new Float32Array(N);
    queue = new Int32Array(N);
    gReady = false;
    stReady = false;
    gridDirty = true;
    fieldDirty = true;
    fieldInit = false;
  };

  /** 3-4 chamfer distance transform (units of cell / 3). Optionally carries the index of the nearest source. */
  const chamfer = (D: Uint16Array, S: Int32Array | null) => {
    const w = gW;
    const h = gH;
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        const c = row + x;
        let d = D[c];
        if (d === 0) continue;
        if (x > 0) {
          const v = D[c - 1] + 3;
          if (v < d) { d = v; if (S) S[c] = S[c - 1]; }
        }
        if (y > 0) {
          const up = c - w;
          let v = D[up] + 3;
          if (v < d) { d = v; if (S) S[c] = S[up]; }
          if (x > 0) {
            v = D[up - 1] + 4;
            if (v < d) { d = v; if (S) S[c] = S[up - 1]; }
          }
          if (x < w - 1) {
            v = D[up + 1] + 4;
            if (v < d) { d = v; if (S) S[c] = S[up + 1]; }
          }
        }
        D[c] = d;
      }
    }
    for (let y = h - 1; y >= 0; y -= 1) {
      const row = y * w;
      for (let x = w - 1; x >= 0; x -= 1) {
        const c = row + x;
        let d = D[c];
        if (d === 0) continue;
        if (x < w - 1) {
          const v = D[c + 1] + 3;
          if (v < d) { d = v; if (S) S[c] = S[c + 1]; }
        }
        if (y < h - 1) {
          const dn = c + w;
          let v = D[dn] + 3;
          if (v < d) { d = v; if (S) S[c] = S[dn]; }
          if (x < w - 1) {
            v = D[dn + 1] + 4;
            if (v < d) { d = v; if (S) S[c] = S[dn + 1]; }
          }
          if (x > 0) {
            v = D[dn - 1] + 4;
            if (v < d) { d = v; if (S) S[c] = S[dn - 1]; }
          }
        }
        D[c] = d;
      }
    }
  };

  const blur3 = (src: Float32Array, dst: Float32Array) => {
    const w = gW;
    const h = gH;
    for (let y = 0; y < h; y += 1) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x += 1) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < w - 1 ? x + 1 : w - 1;
        dst[y * w + x] = (
          src[y0 * w + x0] + src[y0 * w + x] * 2 + src[y0 * w + x1] +
          src[y * w + x0] * 2 + src[y * w + x] * 4 + src[y * w + x1] * 2 +
          src[y1 * w + x0] + src[y1 * w + x] * 2 + src[y1 * w + x1]
        ) * 0.0625;
      }
    }
  };

  const inCell = (x: number, y: number, minE: number) => {
    if (!(x >= 0 && y >= 0 && x < W && y < H)) return false;
    return eArr[((y * gInv) | 0) * gW + ((x * gInv) | 0)] > minE;
  };

  const pushFillPoint = (x: number, y: number, h: number) => {
    if (fillN >= FILL_CAP) return;
    fillX[fillN] = x;
    fillY[fillN] = y;
    fillH[fillN] = h;
    fillN += 1;
  };

  /** Interior fill: a lattice anchored to the canvas (never to the shape), kept where the silhouette is inside. */
  const buildFill = (n: number, minX: number, maxX: number, minY: number, maxY: number) => {
    fillN = 0;
    const limit = Math.floor(FILL_CAP * (qTier === 0 ? 1 : qTier === 1 ? 0.6 : 0.25));
    const target = Math.min(limit, Math.round(flAmount * n));
    if (target < 4 || insideCells < 4) return;
    const area = insideCells * gCell * gCell;
    let s = Math.sqrt(area / target);
    if (s < 1.4 * ref) s = 1.4 * ref;
    const minE = gCell * 0.4;
    if (flStyle === 3) {
      let ring = 0;
      const maxRad = shR * 2.4;
      for (let rad = s * 0.5; rad < maxRad; rad += s) {
        const m = Math.max(5, Math.round((TAU * rad) / s));
        const off = hash(ring, 77) * TAU;
        for (let a = 0; a < m; a += 1) {
          const th = off + (a * TAU) / m;
          const x = shCx + Math.cos(th) * rad;
          const y = shCy + Math.sin(th) * rad;
          if (inCell(x, y, minE)) pushFillPoint(x, y, hash(ring * 131 + a, 79));
        }
        ring += 1;
      }
      return;
    }
    const rowH = flStyle === 2 ? s * 0.866 : s;
    const cs = flCos;
    const sn = flSin;
    let minU = 1e9;
    let maxU = -1e9;
    let minV = 1e9;
    let maxV = -1e9;
    for (let k = 0; k < 4; k += 1) {
      const cx = k & 1 ? maxX : minX;
      const cy = k & 2 ? maxY : minY;
      const u = cx * cs + cy * sn;
      const v = -cx * sn + cy * cs;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const iv0 = Math.floor(minV / rowH) - 1;
    const iv1 = Math.ceil(maxV / rowH) + 1;
    for (let iv = iv0; iv <= iv1; iv += 1) {
      const off = flStyle === 2 && (iv & 1) !== 0 ? 0.5 * s : 0;
      const iu0 = Math.floor((minU - off) / s) - 1;
      const iu1 = Math.ceil((maxU - off) / s) + 1;
      for (let iu = iu0; iu <= iu1; iu += 1) {
        const id = iu * 7349 + iv * 3571;
        let u = iu * s + off;
        let v = iv * rowH;
        if (flStyle === 0) {
          u += (hash(id, 81) - 0.5) * 0.9 * s;
          v += (hash(id, 82) - 0.5) * 0.9 * s;
        }
        const x = u * cs - v * sn;
        const y = u * sn + v * cs;
        if (inCell(x, y, minE)) pushFillPoint(x, y, hash(id, 83));
        if (fillN >= FILL_CAP) return;
      }
    }
  };

  /** Rasterise the particles of the last frames and derive silhouette, edge distance, normals and local colour. */
  const analyze = (n: number) => {
    const w = gW;
    const h = gH;
    const N = w * h;
    occ.fill(0);
    aSum.fill(0);
    rSum.fill(0);
    gSum.fill(0);
    bSum.fill(0);
    let cnt = 0;
    for (let i = 0; i < n; i += 1) {
      const x = px[i];
      const y = py[i];
      if (!(x >= 0 && y >= 0 && x < W && y < H)) continue;
      const c = ((y * gInv) | 0) * w + ((x * gInv) | 0);
      if (occ[c] < 65535) occ[c] += 1;
      aSum[c] += pa[i];
      const col = pc[i];
      rSum[c] += (col >> 16) & 255;
      gSum[c] += (col >> 8) & 255;
      bSum[c] += col & 255;
      cnt += 1;
    }
    if (cnt < 12) {
      gReady = false;
      return;
    }
    let occCells = 0;
    for (let c = 0; c < N; c += 1) if (occ[c] > 0) occCells += 1;
    // Closing radius follows the particle spacing, so sparse outlines close and dense fills are not inflated.
    const spacing = Math.sqrt((occCells * gCell * gCell) / cnt);
    let r = Math.ceil((0.9 * spacing) / gCell);
    if (r < 1) r = 1;
    else if (r > 3) r = 3;
    for (let y = 0; y < h; y += 1) {
      const row = y * w;
      for (let x = 0; x < w; x += 1) {
        let v = 0;
        const a = x - r < 0 ? 0 : x - r;
        const b = x + r >= w ? w - 1 : x + r;
        for (let xx = a; xx <= b; xx += 1) {
          if (occ[row + xx] > 0) { v = 1; break; }
        }
        tmp[row + x] = v;
      }
    }
    for (let y = 0; y < h; y += 1) {
      const a = y - r < 0 ? 0 : y - r;
      const b = y + r >= h ? h - 1 : y + r;
      for (let x = 0; x < w; x += 1) {
        let v = 0;
        for (let yy = a; yy <= b; yy += 1) {
          if (tmp[yy * w + x] > 0) { v = 1; break; }
        }
        msk[y * w + x] = v;
      }
    }
    // Flood the outside from the canvas border; whatever is not reachable is inside (this fills outline-only shapes).
    tmp.fill(0);
    let qh = 0;
    let qt = 0;
    for (let x = 0; x < w; x += 1) {
      if (msk[x] === 0 && tmp[x] === 0) { tmp[x] = 1; queue[qt++] = x; }
      const b = (h - 1) * w + x;
      if (msk[b] === 0 && tmp[b] === 0) { tmp[b] = 1; queue[qt++] = b; }
    }
    for (let y = 0; y < h; y += 1) {
      const a = y * w;
      if (msk[a] === 0 && tmp[a] === 0) { tmp[a] = 1; queue[qt++] = a; }
      const b = a + w - 1;
      if (msk[b] === 0 && tmp[b] === 0) { tmp[b] = 1; queue[qt++] = b; }
    }
    while (qh < qt) {
      const c = queue[qh++];
      const x = c % w;
      if (x > 0 && msk[c - 1] === 0 && tmp[c - 1] === 0) { tmp[c - 1] = 1; queue[qt++] = c - 1; }
      if (x < w - 1 && msk[c + 1] === 0 && tmp[c + 1] === 0) { tmp[c + 1] = 1; queue[qt++] = c + 1; }
      if (c >= w && msk[c - w] === 0 && tmp[c - w] === 0) { tmp[c - w] = 1; queue[qt++] = c - w; }
      if (c < N - w && msk[c + w] === 0 && tmp[c + w] === 0) { tmp[c + w] = 1; queue[qt++] = c + w; }
    }
    let inside = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let mnX = w;
    let mxX = 0;
    let mnY = h;
    let mxY = 0;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const c = y * w + x;
        if (tmp[c] === 0) {
          msk[c] = 1;
          inside += 1;
          sx += x;
          sy += y;
          sxx += x * x + y * y;
          if (x < mnX) mnX = x;
          if (x > mxX) mxX = x;
          if (y < mnY) mnY = y;
          if (y > mxY) mxY = y;
        } else {
          msk[c] = 0;
        }
      }
    }
    insideCells = inside;
    coverage = inside / N;
    if (inside < 10 || coverage > 0.72) {
      // No coherent silhouette (scattered star fields, full-canvas patterns): structure features stay off.
      gReady = false;
      return;
    }
    const mx = sx / inside;
    const my = sy / inside;
    shCx = (mx + 0.5) * gCell;
    shCy = (my + 0.5) * gCell;
    shR = Math.max(4, Math.sqrt(Math.max(0, sxx / inside - mx * mx - my * my)) * gCell * 1.4142);
    shW = (mxX - mnX + 1) * gCell;
    shH = (mxY - mnY + 1) * gCell;
    rHalf = Math.max(4, Math.abs(rampCos) * shW * 0.5 + Math.abs(rampSin) * shH * 0.5);

    for (let c = 0; c < N; c += 1) {
      if (msk[c] === 1) { dIn[c] = INF; dOut[c] = 0; } else { dIn[c] = 0; dOut[c] = INF; }
    }
    chamfer(dIn, null);
    chamfer(dOut, null);
    const inflate = (r + 0.5) * gCell;
    for (let c = 0; c < N; c += 1) {
      eTmp[c] = msk[c] === 1
        ? (dIn[c] / 3 - 0.5) * gCell - inflate
        : -((dOut[c] / 3 - 0.5) * gCell + inflate);
    }
    blur3(eTmp, eArr);
    let maxE = 0;
    for (let c = 0; c < N; c += 1) if (eArr[c] > maxE) maxE = eArr[c];
    inR = Math.max(6 * ref, maxE * 0.92);
    // Outward normals from the smoothed distance field; the magnitude drops towards the medial axis.
    const inv2 = 1 / (2 * gCell);
    for (let y = 0; y < h; y += 1) {
      const y0 = y > 0 ? y - 1 : 0;
      const y1 = y < h - 1 ? y + 1 : h - 1;
      for (let x = 0; x < w; x += 1) {
        const x0 = x > 0 ? x - 1 : 0;
        const x1 = x < w - 1 ? x + 1 : w - 1;
        const c = y * w + x;
        nxT[c] = -(eArr[y * w + x1] - eArr[y * w + x0]) * inv2 * (x1 - x0 === 2 ? 1 : 2);
        nyT[c] = -(eArr[y1 * w + x] - eArr[y0 * w + x]) * inv2 * (y1 - y0 === 2 ? 1 : 2);
      }
    }
    blur3(nxT, gnx);
    blur3(nyT, gny);
    for (let c = 0; c < N; c += 1) {
      const m2 = gnx[c] * gnx[c] + gny[c] * gny[c];
      if (m2 > 1) {
        const k = 1 / Math.sqrt(m2);
        gnx[c] *= k;
        gny[c] *= k;
      }
    }
    // Nearest particle cell for every cell (local colour and opacity for fill points).
    for (let c = 0; c < N; c += 1) {
      if (occ[c] > 0) {
        dSrc[c] = 0;
        srcI[c] = c;
        const k = 1 / occ[c];
        cellCol[c] = ((rSum[c] * k + 0.5) << 16) | ((gSum[c] * k + 0.5) << 8) | ((bSum[c] * k + 0.5) | 0);
        cellAl[c] = aSum[c] * k;
      } else {
        dSrc[c] = INF;
        srcI[c] = c;
      }
    }
    chamfer(dSrc, srcI);
    if (flAmount > 0) buildFill(cnt, mnX * gCell, (mxX + 1) * gCell, mnY * gCell, (mxY + 1) * gCell);
    else fillN = 0;
    gReady = true;
    if (!fieldInit) fieldDirty = true;
    analyses += 1;
  };

  /* --------------------------------------------------------------- flow field */
  const updateField = () => {
    const w = gW;
    const h = gH;
    // Noise features scale with the formation; time moves the domain and crossfades two layers.
    const lambda = Math.max(10, inR * (2.4 - 1.9 * fwScale));
    nfF = 1 / lambda;
    const f = nfF;
    const t = T * fwSpeed;
    const ox = t * 0.37;
    const oy = t * 0.23;
    const mixB = fwTurb * 0.7;
    const eps = Math.max(2, gCell * 0.8);
    const curlK = 1 / (2 * eps * f * 2.2);
    const near0 = Math.max(4, inR * 0.55);
    const step = fieldDirty ? 1 : 3;
    const start = fieldDirty ? 0 : fieldPhase;
    for (let y = start; y < h; y += step) {
      const py0 = (y + 0.5) * gCell;
      for (let x = 0; x < w; x += 1) {
        const c = y * w + x;
        const pxx = (x + 0.5) * gCell;
        const e = eArr[c];
        const near = fwLocal > 0 ? 1 - fwLocal * (1 - Math.exp(-(e > 0 ? e : 0) / near0)) : 1;
        let vx = 0;
        let vy = 0;
        if (fwT > 0) {
          const k = fwT * near;
          vx += -gny[c] * k;
          vy += gnx[c] * k;
        }
        if (fwO > 0) {
          const k = fwO * near;
          vx += gnx[c] * k;
          vy += gny[c] * k;
        }
        // curl noise: always present at a low level so the field never has dead spots
        const wk = fwK + 0.06 + (1 - near) * fwLocal * 0.9;
        const nxp = pxx * f + ox;
        const nyp = py0 * f + oy;
        const ex = eps * f;
        const a1 = nz(nxp, nyp + ex) + mixB * nz(nxp * 2.3 - oy, (nyp + ex) * 2.3 + ox);
        const a2 = nz(nxp, nyp - ex) + mixB * nz(nxp * 2.3 - oy, (nyp - ex) * 2.3 + ox);
        const b1 = nz(nxp + ex, nyp) + mixB * nz((nxp + ex) * 2.3 - oy, nyp * 2.3 + ox);
        const b2 = nz(nxp - ex, nyp) + mixB * nz((nxp - ex) * 2.3 - oy, nyp * 2.3 + ox);
        vx += (a1 - a2) * curlK * wk;
        vy += -(b1 - b2) * curlK * wk;
        if (fwS > 0 || fwR > 0) {
          const dx = pxx - shCx;
          const dy = py0 - shCy;
          const d = Math.sqrt(dx * dx + dy * dy) + 1e-3;
          vx += (-dy / d) * fwS + (dx / d) * fwR;
          vy += (dx / d) * fwS + (dy / d) * fwR;
        }
        if (fwD > 0) {
          vx += fwCos * fwD;
          vy += fwSin * fwD;
        }
        ffx[c] = vx;
        ffy[c] = vy;
      }
    }
    if (fieldDirty) {
      fieldDirty = false;
      fieldInit = true;
    } else {
      fieldPhase = (fieldPhase + 1) % 3;
    }
  };

  /* ----------------------------------------------------------- grid sampling */
  const sampleStruct = (x: number, y: number) => {
    let gx = x * gInv - 0.5;
    let gy = y * gInv - 0.5;
    if (gx < 0) gx = 0;
    else if (gx > gW - 1.001) gx = gW - 1.001;
    if (gy < 0) gy = 0;
    else if (gy > gH - 1.001) gy = gH - 1.001;
    const x0 = gx | 0;
    const y0 = gy | 0;
    const tx = gx - x0;
    const ty = gy - y0;
    const c = y0 * gW + x0;
    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;
    sE = eArr[c] * w00 + eArr[c + 1] * w10 + eArr[c + gW] * w01 + eArr[c + gW + 1] * w11;
    sNx = gnx[c] * w00 + gnx[c + 1] * w10 + gnx[c + gW] * w01 + gnx[c + gW + 1] * w11;
    sNy = gny[c] * w00 + gny[c + 1] * w10 + gny[c + gW] * w01 + gny[c + gW + 1] * w11;
    sNm = Math.sqrt(sNx * sNx + sNy * sNy);
  };

  const sampleFlow = (x: number, y: number) => {
    let gx = x * gInv - 0.5;
    let gy = y * gInv - 0.5;
    if (gx < 0) gx = 0;
    else if (gx > gW - 1.001) gx = gW - 1.001;
    if (gy < 0) gy = 0;
    else if (gy > gH - 1.001) gy = gH - 1.001;
    const x0 = gx | 0;
    const y0 = gy | 0;
    const tx = gx - x0;
    const ty = gy - y0;
    const c = y0 * gW + x0;
    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;
    sFx = ffx[c] * w00 + ffx[c + 1] * w10 + ffx[c + gW] * w01 + ffx[c + gW + 1] * w11;
    sFy = ffy[c] * w00 + ffy[c + 1] * w10 + ffy[c + gW] * w01 + ffy[c + gW + 1] * w11;
  };

  /* ------------------------------------------------------- structure features */
  /** Brightness factor of the interior pattern (1 = neutral). */
  const patternAt = (x: number, y: number, e: number): number => {
    let v = 0.5;
    const wq = inWarp > 0 ? (nz(x * patF + 5.2, y * patF + 1.3) - 0.5) * inWarp * 2.2 : 0;
    switch (inPat) {
      case 1: {
        const q = e / patSp + wq;
        v = 0.5 + 0.5 * Math.cos(q * TAU);
        v = v * v * (3 - 2 * v);
        break;
      }
      case 2: {
        const a = Math.atan2(y - shCy, x - shCx) / TAU;
        const q = a * fanK + wq * 1.5;
        v = 0.5 + 0.5 * Math.cos(q * TAU);
        v = Math.pow(v, 2.2);
        break;
      }
      case 3: {
        const u = (x * inCos + y * inSin) / patSp + wq;
        const w = (-x * inSin + y * inCos) / patSp + wq * 0.7;
        const du = u - Math.floor(u) - 0.5;
        const dw = w - Math.floor(w) - 0.5;
        v = 1 - smooth((Math.sqrt(du * du + dw * dw) - 0.12) / 0.3);
        break;
      }
      case 4: {
        const u = (x * inCos + y * inSin) / patSp + wq;
        const w = (-x * inSin + y * inCos) / patSp + wq * 0.7;
        const row = Math.round(w / 0.866);
        const off = (row & 1) !== 0 ? 0.5 : 0;
        const col = Math.round(u - off);
        const du = u - (col + off);
        const dw = w - row * 0.866;
        v = 1 - smooth((Math.sqrt(du * du + dw * dw) - 0.14) / 0.28);
        break;
      }
      case 5: {
        const nn = nz(x * patF * 1.6 + 11.3, y * patF * 1.6 - 4.7);
        v = Math.pow(1 - Math.abs(2 * nn - 1), 4);
        break;
      }
      default:
        return 1;
    }
    const f = 1 + inStr * (2 * v - 1) * 1.15;
    return f < 0.04 ? 0.04 : f;
  };

  /** Ramp colour for a position. `col` is the colour the particle would have without a ramp. */
  const rampColor = (col: number, x: number, y: number, e: number, h: number): number => {
    let t = 0.5;
    switch (rampMode) {
      case 1: t = clamp01(e / (inR * rampSpan)); break;
      case 2: t = 0.5 + ((x - shCx) * rampCos + (y - shCy) * rampSin) / (2 * rHalf); break;
      case 3: t = Math.sqrt((x - shCx) * (x - shCx) + (y - shCy) * (y - shCy)) / (shR * 1.8); break;
      case 4: t = Math.atan2(y - shCy, x - shCx) / TAU + 0.5; break;
      default: t = nz(x * rampNf + 3.1, y * rampNf + 7.7); break;
    }
    t = t * rampScale + rampShift + (h - 0.5) * rampVar * 2 + T * rampSpeed * 0.12;
    if (rampFold) {
      t -= Math.floor(t);
      t = 1 - Math.abs(2 * t - 1);
    }
    return q16(mixRgb(col, rampLut[(clamp01(t) * 63 + 0.5) | 0], rampBlend));
  };

  const animCoord = (mode: number, reveal: boolean, x: number, y: number, e: number, h: number): number => {
    switch (mode) {
      case 1: return 0.5 + ((x - shCx) * anCos + (y - shCy) * anSin) / (shR * 3.4);
      case 2: return Math.sqrt((x - shCx) * (x - shCx) + (y - shCy) * (y - shCy)) / (shR * 1.7);
      case 3: return clamp01(e / inR);
      default: return reveal ? h : nz(x * nfF * 1.4 + 2.2, y * nfF * 1.4 + 9.1);
    }
  };

  /** Wave and reveal envelope for one point: sets aA (opacity), aI (brightness) and aSz (size) factors. */
  const animAt = (x: number, y: number, e: number, h: number) => {
    aA = 1;
    aI = 1;
    aSz = 1;
    if (wvMode > 0) {
      const c = animCoord(wvMode, false, x, y, e, h);
      let d = c * wvCycles - T * wvSpeed * 0.25;
      d = d - Math.floor(d) - 0.5;
      const wv = Math.exp(-(d * d) / (2 * wvWidth * wvWidth));
      aI += wvStr * 2.4 * wv;
      aSz += wvStr * 0.4 * wv;
    }
    if (rvMode > 0) {
      const c = animCoord(rvMode, true, x, y, e, h);
      const vis = smooth((rvTheta * (1 + rvSoft) - c) / rvSoft);
      aA *= vis;
      aSz *= 0.3 + 0.7 * vis;
    }
  };

  /** Direction for strands, petals and wisps (sets dirX / dirY). Needs the flow field for the Flow alignment. */
  const alignDirection = (i: number, x: number, y: number, vx: number, vy: number) => {
    if (formAlign === 0 && stReady) {
      sampleFlow(x, y);
      const m = Math.sqrt(sFx * sFx + sFy * sFy);
      if (m > 1e-5) { dirX = sFx / m; dirY = sFy / m; return; }
    } else if (formAlign === 1 && stReady) {
      sampleStruct(x, y);
      if (sNm > 0.12) { dirX = -sNy / sNm; dirY = sNx / sNm; return; }
    } else if (formAlign === 2) {
      const m = Math.sqrt(vx * vx + vy * vy);
      if (m > 0.05) { dirX = vx / m; dirY = vy / m; return; }
    }
    const a = rF[i] * TAU;
    dirX = Math.cos(a);
    dirY = Math.sin(a);
  };


  /** Capture the context's base transform once per frame. */
  const captureBase = (ctx: CanvasRenderingContext2D) => {
    baseKnown = true;
    const m = typeof ctx.getTransform === "function" ? ctx.getTransform() : null;
    if (m) {
      bA = m.a; bB = m.b; bC = m.c; bD = m.d; bE = m.e; bF = m.f;
    } else {
      bA = dpr; bB = 0; bC = 0; bD = dpr; bE = 0; bF = 0;
    }
  };
  /** Set a CSS-pixel local matrix (a b c d tx ty) on top of the base transform. */
  const setLocal = (ctx: CanvasRenderingContext2D, l0: number, l1: number, l2: number, l3: number, tx: number, ty: number) => {
    ctx.setTransform(
      bA * l0 + bC * l1, bB * l0 + bD * l1, bA * l2 + bC * l3, bB * l2 + bD * l3,
      bA * tx + bC * ty + bE, bB * tx + bD * ty + bF,
    );
  };
  const resetBase = (ctx: CanvasRenderingContext2D) => {
    ctx.setTransform(bA, bB, bC, bD, bE, bF);
  };

  /** Draws a (curved) strand centred on a point, following the flow field in both directions. */
  const traceStrand = (x: number, y: number, dx0: number, dy0: number, len: number, segs: number, rgb: number, a0: number, taper: number, follow: boolean) => {
    const step = (len * 0.5) / segs;
    for (let side = 0; side < 2; side += 1) {
      const sgn = side === 0 ? 1 : -1;
      let cx = x;
      let cy = y;
      let ddx = dx0 * sgn;
      let ddy = dy0 * sgn;
      for (let s = 0; s < segs; s += 1) {
        if (follow) {
          sampleFlow(cx, cy);
          const m = Math.sqrt(sFx * sFx + sFy * sFy);
          if (m > 1e-5) {
            let ux = sFx / m;
            let uy = sFy / m;
            if (ux * ddx + uy * ddy < 0) { ux = -ux; uy = -uy; }
            ddx = ddx * 0.35 + ux * 0.65;
            ddy = ddy * 0.35 + uy * 0.65;
            const dl = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
            ddx /= dl;
            ddy /= dl;
          }
        }
        const nx = cx + ddx * step;
        const ny = cy + ddy * step;
        pushLine(rgb, a0 * (1 - taper * ((s + 1) / segs)), cx, cy, nx, ny, 2);
        cx = nx;
        cy = ny;
      }
      if (side === 0) { trEx1 = cx; trEy1 = cy; } else { trEx2 = cx; trEy2 = cy; }
    }
  };

  /** Draws the particle in its chosen form. Returns true when the form replaced the round core. */
  const drawForm = (
    ctx: CanvasRenderingContext2D, i: number, x: number, y: number, x0: number, y0: number, vx: number, vy: number,
    r: number, col: number, aCore: number, phase: number,
  ): boolean => {
    if (formIdx <= 2) {
      // Strand (follows the field) and Streak (straight)
      alignDirection(i, x0, y0, vx, vy);
      const len = formLen * (10 + 26 * rS[i]) * ref * (0.55 + 0.45 * budget);
      const follow = formIdx === 1 && formCurl > 0.02 && formAlign === 0 && stReady;
      let segs = follow ? Math.max(1, Math.round(1 + 3 * formCurl)) : 1;
      if (qTier === 2 && segs > 2) segs = 2;
      if (drawnCount > 6000 && segs > 2) segs -= 1;
      if (budget < 0.6 && segs > 1) segs -= 1;
      const a = aCore * 0.62;
      traceStrand(x, y, dirX, dirY, len, segs, col, a, formTaper, follow);
      if (formGlow > 0.02) {
        pushLine(col, a * formGlow * 0.4, trEx1, trEy1, trEx2, trEy2, 3);
      }
      const head = Math.max(minD, r * 0.9);
      pushDot(col, aCore * 0.85, x - head / 2, y - head / 2, head);
      return true;
    }
    const s = Math.max(2, r * 2.4 * formSize);
    if (formIdx === 3) {
      alignDirection(i, x0, y0, vx, vy);
      const th = T * formSpin * (1.2 + rV[i]) + phase;
      const flip = Math.abs(Math.cos(th));
      const asp = Math.max(0.12, formAspect * (0.35 + 0.65 * flip));
      const phi = Math.atan2(dirY, dirX) + (formAlign === 3 ? T * 0.25 * formSpin : 0);
      const cs = Math.cos(phi);
      const sn = Math.sin(phi);
      ctx.globalAlpha = Math.min(1, aCore * (0.55 + 0.45 * flip));
      setLocal(ctx, cs * s, sn * s, -sn * s * asp, cs * s * asp, x, y);
      ctx.drawImage(petalSprite(col), -0.5, -0.5, 1, 1);
      resetBase(ctx);
      return true;
    }
    const sprite = shapeSprite(formIdx, col);
    ctx.globalAlpha = aCore > 1 ? 1 : aCore;
    if (formSpin > 0.02 && formIdx !== 4) {
      const phi = T * formSpin * (0.6 + rV[i]) + phase;
      const cs = Math.cos(phi);
      const sn = Math.sin(phi);
      setLocal(ctx, cs * s, sn * s, -sn * s, cs * s, x, y);
      ctx.drawImage(sprite, -0.5, -0.5, 1, 1);
      resetBase(ctx);
    } else {
      ctx.drawImage(sprite, x - s / 2, y - s / 2, s, s);
    }
    return true;
  };

  /** Companions released by edge particles: they are born at the edge, drift outwards, fade and respawn. */
  const emitFor = (
    ctx: CanvasRenderingContext2D, i: number, x0: number, y0: number, aEff: number, col: number, edge: number,
    nx: number, ny: number, nm: number, r: number,
  ) => {
    let ux = 0;
    let uy = -1;
    if (nm > 0.18) { ux = nx / nm; uy = ny / nm; }
    else { sampleFlow(x0, y0); const m = Math.sqrt(sFx * sFx + sFy * sFy) || 1; ux = sFx / m; uy = sFy / m; }
    const tx = -uy;
    const ty = ux;
    const nComp = Math.max(1, Math.min(emCount, qTier === 2 ? 1 : 3));
    for (let c = 0; c < nComp; c += 1) {
      const h1 = c === 0 ? rS[i] : hash(i, 301 + c * 13);
      const h2 = c === 0 ? rB[i] : hash(i, 302 + c * 13);
      const h3 = c === 0 ? rO[i] : hash(i, 303 + c * 13);
      const life = 1.8 / (0.2 + emSpeed) * (0.7 + 0.6 * h1);
      let u = T / life + h2;
      u -= Math.floor(u);
      const env = smooth(u / 0.16) * (1 - smooth((u - 0.5) / 0.5));
      if (env < 0.03) continue;
      const ease = 1 - (1 - u) * (1 - u);
      const dist = emReach * inR * ease * (0.6 + 0.8 * h3);
      const lat = sinq(u * TAU * 1.3 + h3 * TAU) * emCurl * dist * 0.55;
      const cx = x0 + ux * dist + tx * lat;
      const cy = y0 + uy * dist + ty * lat;
      const a = aEff * emOp * env * (0.35 + 0.65 * edge);
      if (a < 0.01) continue;
      if (emKind === 0) {
        const len = (7 + 16 * u) * ref * emSize * (0.7 + 0.6 * h1);
        const bx = ux * 0.75 + tx * lat * 0.02;
        const by = uy * 0.75 + ty * lat * 0.02;
        const bl = Math.sqrt(bx * bx + by * by) || 1;
        traceStrand(cx, cy, bx / bl, by / bl, len, 2, col, a * 0.7, 0.85, stReady);
      } else if (emKind === 1) {
        microDot(col, a, cx, cy, (0.9 + 1.4 * (1 - u) * h1) * ref * emSize * Math.max(0.6, r));
      } else if (emKind === 2) {
        const s = (3 + 4 * h1) * ref * emSize;
        const th = T * (0.8 + h2) + h3 * TAU;
        const asp = Math.max(0.15, 0.55 * Math.abs(Math.cos(th)) + 0.1);
        const phi = h3 * TAU + u * 2;
        const cs = Math.cos(phi);
        const sn = Math.sin(phi);
        ctx.globalAlpha = Math.min(1, a);
        setLocal(ctx, cs * s, sn * s, -sn * s * asp, cs * s * asp, cx, cy);
        ctx.drawImage(petalSprite(col), -0.5, -0.5, 1, 1);
        resetBase(ctx);
      } else {
        const s = (3.5 + 5 * h1) * ref * emSize;
        ctx.globalAlpha = Math.min(1, a);
        ctx.drawImage(shapeSprite(6, col), cx - s / 2, cy - s / 2, s, s);
      }
    }
  };

  /** Interior fill points: queued as batched micro dots, lit by the local particle colour and opacity. */
  const pushFill = () => {
    if (fillN === 0 || !stReady) return;
    const band = Math.max(2 * ref, edgeW * inR);
    const sizeBase = flSize * ref * 0.95;
    for (let j = 0; j < fillN; j += 1) {
      const x = fillX[j];
      const y = fillY[j];
      const h = fillH[j];
      const c = ((y * gInv) | 0) * gW + ((x * gInv) | 0);
      const e = eArr[c];
      if (e <= 0 || dSrc[c] >= INF) continue;
      const s = srcI[c];
      let a = cellAl[s] * flBright;
      if (a < 0.015) continue;
      if (flEdgeFade > 0) a *= 1 - flEdgeFade * (1 - smooth(e / (band * 1.8)));
      if (inPat > 0) a *= patternAt(x, y, e);
      if (flTwinkle > 0) a *= 1 + flTwinkle * 0.75 * sinq(T * (0.8 + 2 * h) + h * TAU);
      let size = sizeBase * (0.7 + 0.6 * h);
      if (wvMode > 0 || rvMode > 0) {
        animAt(x, y, e, h);
        a *= aA * aI;
        size *= aSz;
      }
      if (a < 0.012) continue;
      let col = cellCol[s];
      if (rampMode > 0) col = rampColor(col, x, y, e, h);
      microDot(col, a * 0.9, x, y, size);
    }
  };

  /* ------------------------------------------------------------------ frame */
  const begin = (
    cfg: AppearanceSettings | null | undefined,
    width: number,
    height: number,
    pixelRatio: number,
    timeMs: number,
    formation: { x: number; y: number; r: number },
    px0: number,
    py0: number,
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
    baseKnown = false;
    prevDrawn = drawnMax;
    drawnMax = 0;
    on = !!cfg && cfg.enabled;
    if (!on || !cfg) {
      haveFrame = false;
      return;
    }
    W = width;
    H = height;
    ref = clamp(Math.min(width, height) / 600, 0.5, 2.5);
    if (Math.abs(pixelRatio - spriteDpr) > 0.01) {
      spriteDpr = pixelRatio;
      dpr = Math.max(0.5, pixelRatio);
      coreCache.clear();
      glowCache.clear();
      gridDirty = true;
    }
    if (cfg !== C) configure(cfg);
    const n = Math.max(1, count);
    drawnCount = n;
    grow(n);
    buildRaw(n, cfg.seed);
    if (derivedFor !== cfg || derivedN < n) derive(cfg, n);
    T = timeMs * 0.001;
    ptrX = px0;
    ptrY = py0;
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
    const tx = pointerOn ? px0 / W - 0.5 : 0;
    const ty = pointerOn ? py0 / H - 0.5 : 0;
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

    // Silhouette analysis (every few frames) and the animated flow field.
    if (useGrid) {
      ensureGrid();
      anCounter += 1;
      const interval = qTier === 0 ? 4 : qTier === 1 ? 7 : 12;
      if (haveFrame && prevDrawn > 8 && (!gReady || anCounter >= interval || gridDirty)) {
        analyze(Math.min(prevDrawn, cap));
        anCounter = 0;
        gridDirty = false;
      }
      if (gReady) updateField();
    } else {
      gReady = false;
    }
    stReady = useGrid && gReady;
    if (!stReady) {
      shCx = fx;
      shCy = fy;
      shR = fr;
      shW = fr * 2;
      shH = fr * 2;
      inR = Math.max(8, fr * 0.5);
      rHalf = fr;
      nfF = 1 / Math.max(10, inR * 1.3);
    }
    patSp = (5 + 34 * inScale) * ref;
    patF = 1 / (patSp * 3.5);
    fanK = Math.round(8 + 24 * inScale);
    rampNf = 1 / Math.max(10, shR * 0.9);
    edgeSerrF = 1 / ((4 + 40 * (C ? (C.structure ? C.structure.edge.serrationScale : 0.5) : 0.5)) * ref);
    if (rvMode > 0) {
      const cyc = 2 * rvTime + 2 * rvHold;
      const tc = T - Math.floor(T / cyc) * cyc;
      const ease = (u: number) => u * u * (3 - 2 * u);
      if (tc < rvTime) rvTheta = ease(tc / rvTime);
      else if (tc < rvTime + rvHold) rvTheta = 1;
      else if (tc < 2 * rvTime + rvHold) rvTheta = 1 - ease((tc - rvTime - rvHold) / rvTime);
      else rvTheta = 0;
    } else {
      rvTheta = 1;
    }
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
    if (!baseKnown) captureBase(ctx);
    const baseRgb = parseColor(color);
    // Remembered for the silhouette analysis of the next frames.
    px[i] = x0;
    py[i] = y0;
    pa[i] = alpha;
    pc[i] = baseRgb;
    if (i >= drawnMax) drawnMax = i + 1;

    const k = softMote ? 2 : kind[i];
    const phase = rP[i] * TAU;

    // Silhouette sample at the real position (before the render-only depth offsets).
    let eP = 0;
    let nrx = 0;
    let nry = 0;
    let nrm = 0;
    if (stReady) {
      sampleStruct(x0, y0);
      eP = sE;
      nrx = sNx;
      nry = sNy;
      nrm = sNm;
    }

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
      let rr: number;
      if (stReady && stShape) {
        // Follows the real silhouette: 1 on the edge, 0 deep inside.
        rr = 1 - clamp01(eP / inR);
      } else {
        const ddx = x - fx;
        const ddy = y - fy;
        rr = Math.sqrt(ddx * ddx + ddy * ddy) * fInv;
      }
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

    // Structure: edge light, interior dimming and patterns, waves and reveals.
    let sI = 1;
    let sS = 1;
    let aS = 1;
    let E = 0;
    if (stReady && stOn) {
      const band = Math.max(2 * ref, edgeW * inR);
      E = eP <= 0 ? 1 : 1 - smooth(eP / band);
      if (edgeGlowK > 0) sI *= 1 + edgeGlowK * 1.5 * E;
      if (edgeSizeK > 0) sS *= 1 + edgeSizeK * E;
      if (edgeSerr > 0 && E > 0.02) {
        const nn = nz(x0 * edgeSerrF + T * 0.15, y0 * edgeSerrF - T * 0.1);
        sI *= Math.max(0.12, 1 + edgeSerr * (nn - 0.5) * 3.4 * E);
      }
      if (inDim > 0) sI *= 1 - inDim * 0.92 * smooth((eP - band * 0.5) / (band * 2.5));
      if (inPat > 0) sI *= patternAt(x0, y0, eP);
    }
    if (wvMode > 0 || rvMode > 0) {
      animAt(x0, y0, eP, rH[i]);
      sI *= aI;
      sS *= aSz;
      aS = aA;
    }

    const sp2 = vx * vx + vy * vy;
    const speed = sp2 > 0 ? Math.sqrt(sp2) : 0;
    const speedN = speed * 0.33 > 1 ? 1 : speed * 0.33;
    let accent = 1;
    if (k === 3) accent += accFlick * 0.9 * sinq(T * (0.9 + rV[i] * 2.1) + phase);
    else if (k === 0 && recipe[5] > 0) accent += recipe[5] * 0.6 * sinq(T * (0.9 + rV[i] * 2.1) + phase);
    if ((k === 1 || k === 3) && accPulse > 0) accent += accPulse * 0.45 * sinq(T * 1.1 + phase * 2.7);

    const inten = coreBr * br[i] * KIND_BRIGHT[k] * dBr * lf * sI * accent * (1 + colVel * speedN * 1.3 + recipe[8] * speedN) * colInt;
    if (inten < 0.02) return;
    const aEff = alpha * (k === 0 ? recipe[1] : KIND_OPACITY[k]) * op[i] * dOp * coreOp * aS * (softMote ? 0.5 : 1);
    if (aEff < 0.01) return;
    const aCore = aEff * (inten > 1 ? 1 : inten);
    const over = inten > 1 ? inten - 1 : 0;

    let r = size * (k === 0 ? recipe[0] : KIND_RADIUS[k]) * coreSz * sz[i] * dSize * lSize * sS * (softMote ? 1.8 : 1);
    if (r < 0.08) r = 0.08;

    let col = colorFast ? baseRgb : finalColor(baseRgb, hueOn ? hStep[i] : 0, tintOn ? Math.min(3, Math.round((1 - z) * 3)) : 0);
    if (rampMode > 0 && (rampMode !== 1 || stReady)) col = rampColor(col, x0, y0, eP, rH[i]);
    if (E > 0.01 && edgeColor >= 0) col = q16(mixRgb(col, edgeColor, edgeColorAmt * E));

    /* ---- core --------------------------------------------------------- */
    if (k === 2) {
      // Atmospheric: a soft, faint sprite only. It never competes with the sharp particles.
      const R = Math.max(r * 2.6, 1.6);
      const dev = R * 2 * dpr;
      ctx.globalAlpha = Math.min(1, aEff * Math.min(1.4, inten) * 0.85);
      ctx.drawImage(glowSprite(col, 3, 2, dev <= 28 ? 0 : dev <= 56 ? 1 : 2), x - R, y - R, R * 2, R * 2);
    } else {
      const profile = k === 0 ? profileIdx : profileIdx === 4 ? 0 : profileIdx;
      let formed = false;
      if (formOn && k === 0 && rF[i] < formShare) formed = drawForm(ctx, i, x, y, x0, y0, vx, vy, r, col, aCore, phase);
      if (formed) {
        // the form replaced the round core
      } else if ((k === 0 && profile === 4) || r < microThr) {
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
        if (k === 0 && E > 0 && edgeGlowK > 0) {
          // Edge particles of a silhouette are the first to glow.
          gf += E * edgeGlowK * 0.85 * smooth((inten - 0.1) / 0.3) * GLOW_SCALE[qTier];
          if (gf > 1) gf = 1;
        }
        if (gf > 0.03) {
          let gR = r * glowRad * (k === 0 ? recipe[4] / 3.2 : k === 3 ? 0.9 : 1.15) * gVar[i];
          if (gR < r * 1.6) gR = r * 1.6;
          if (gR > 48 * ref) gR = 48 * ref;
          const gcol = glowFixed >= 0 ? glowFixed : col;
          const dev = gR * 2 * dpr;
          const ga = aEff * glowInt * (k === 0 ? Math.max(recipe[3], edgeGlowK > 0 ? 0.8 : 0) : k === 3 ? 1.15 : 0.95) * gf * 0.42 * (inten > 1.6 ? 1.6 : inten);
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
            const pc2 = accPtr * (1 - Math.sqrt(d2) / reach);
            const f = T * 1.3 + rV[i] * 5.1;
            if (f - Math.floor(f) < pc2 * 0.22 && strength < 0.85) strength = 0.85;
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

      /* ---- edge emission ---------------------------------------------------- */
      if (emAmount > 0 && stReady && k !== 3 && rG[i] < emAmount * clamp01(E * 1.8)) {
        emitFor(ctx, i, x0, y0, aEff, col, E, nrx, nry, nrm, r);
      }
    }
  };

  /* ----------------------------------------------------------------- flush */
  const end = (ctx: CanvasRenderingContext2D) => {
    if (!on || !C) return;
    haveFrame = true;
    if (flAmount > 0) pushFill();
    const previousOp = ctx.globalCompositeOperation;
    const trails = C.trails;
    if (lineActive.length > 0) {
      let curOp = "";
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      const w = trails.width;
      for (let n = 0; n < lineActive.length; n += 1) {
        const b = lineActive[n];
        // Streak trails honour the blend setting; strands are always additive.
        const wantOp = b.kind < 2 && trails.blend !== "Add" ? "source-over" : "lighter";
        if (wantOp !== curOp) {
          ctx.globalCompositeOperation = wantOp;
          curOp = wantOp;
        }
        ctx.strokeStyle = b.s;
        ctx.lineWidth = b.kind === 0 ? w : b.kind === 1 ? w * (2.2 + 2 * trails.softness) : b.kind === 2 ? formWidth * (0.8 + 0.2 * ref) : formWidth * 3.4;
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

  const inspect = (): StructureInfo => ({
    ready: stReady,
    cells: insideCells,
    coverage,
    inner: inR,
    centerX: shCx,
    centerY: shCy,
    radius: shR,
    fillPoints: fillN,
    analyses,
  });

  return { begin, active, draw, end, inspect };
}
