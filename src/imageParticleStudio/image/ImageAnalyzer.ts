/**
 * Image analysis: turns RGBA pixels into the per-pixel maps the sampler weighs
 * (luminance, edges, local detail, colour distinctiveness, subject mask, boundary distance, colour regions).
 * Pure functions over typed arrays — runs in a worker, the export runtime and node tests alike.
 */
import type { SamplingConfig } from "../core/types";

export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface AnalysisMaps {
  width: number;
  height: number;
  /** 0..1 luminance. */
  luma: Float32Array;
  /** 0..1 saturation. */
  sat: Float32Array;
  /** 0..1 gradient magnitude (luma + colour), plus the subject silhouette. */
  edge: Float32Array;
  /** 0..1 local contrast. */
  detail: Float32Array;
  /** 0..1 how different the colour is from the subject's mean colour. */
  chroma: Float32Array;
  /** 0..1 soft subject mask (alpha and background removal applied). */
  subject: Float32Array;
  /** Distance in pixels from each pixel to the nearest subject boundary or image border. */
  dist: Float32Array;
  /** 0 = background, 1..k = colour region. */
  region: Uint8Array;
  /** Mean subject colour, 0..255. */
  mean: [number, number, number];
}

type AnalysisConfig = Pick<SamplingConfig, "background" | "alphaThreshold" | "regions" | "seed" | "invertBrightness">;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Value below which `p` of the entries fall (histogram based, 0..1 data). */
export function percentile(values: Float32Array, p: number): number {
  const bins = new Uint32Array(1025);
  let n = 0;
  for (let i = 0; i < values.length; i++) { const v = values[i]; if (v > 0) { bins[Math.min(1024, (v * 1024) | 0)]++; n++; } }
  if (n === 0) return 0;
  let acc = 0;
  const target = n * p;
  for (let i = 0; i < bins.length; i++) { acc += bins[i]; if (acc >= target) return (i + 1) / 1024; }
  return 1;
}

function normalizeBy(values: Float32Array, scale: number): void {
  const k = scale > 1e-6 ? 1 / scale : 1;
  for (let i = 0; i < values.length; i++) { const v = values[i] * k; values[i] = v > 1 ? 1 : v; }
}

/** Separable box blur, in place, `passes` times (3 passes ≈ gaussian). Edges clamp. */
export function boxBlur(data: Float32Array, w: number, h: number, radius: number, passes = 2): void {
  const r = Math.max(0, Math.round(radius));
  if (r === 0) return;
  const tmp = new Float32Array(Math.max(w, h));
  const inv = 1 / (2 * r + 1);
  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += data[row + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) {
        tmp[x] = sum * inv;
        sum += data[row + Math.min(w - 1, x + r + 1)] - data[row + Math.max(0, x - r)];
      }
      for (let x = 0; x < w; x++) data[row + x] = tmp[x];
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += data[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) {
        tmp[y] = sum * inv;
        sum += data[Math.min(h - 1, y + r + 1) * w + x] - data[Math.max(0, y - r) * w + x];
      }
      for (let y = 0; y < h; y++) data[y * w + x] = tmp[y];
    }
  }
}

function median(values: number[]): number {
  values.sort((a, b) => a - b);
  return values[values.length >> 1] ?? 0;
}

/** Subject mask from alpha plus the chosen background-removal mode. */
function buildSubject(img: RGBAImage, luma: Float32Array, cfg: AnalysisConfig): Float32Array {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const mask = new Float32Array(n);
  const { mode, threshold, feather } = cfg.background;
  const at = cfg.alphaThreshold;
  for (let i = 0; i < n; i++) {
    const a = data[i * 4 + 3] / 255;
    mask[i] = mode === "alpha" ? (a < at ? 0 : a) : a < at ? 0 : 1;
  }
  if (mode === "dark") {
    for (let i = 0; i < n; i++) mask[i] *= smoothstep(threshold * 0.5, threshold * 0.5 + Math.max(0.01, feather), luma[i]);
  } else if (mode === "light") {
    for (let i = 0; i < n; i++) mask[i] *= 1 - smoothstep(1 - threshold * 0.5 - Math.max(0.01, feather), 1 - threshold * 0.5, luma[i]);
  } else if (mode === "border") {
    // Background colour = per-channel median of the image border; flood-fill inwards while pixels stay close to it.
    const rs: number[] = [], gs: number[] = [], bs: number[] = [];
    const sample = (x: number, y: number) => { const o = (y * w + x) * 4; rs.push(data[o]); gs.push(data[o + 1]); bs.push(data[o + 2]); };
    const step = Math.max(1, Math.floor(Math.max(w, h) / 256));
    for (let x = 0; x < w; x += step) { sample(x, 0); sample(x, h - 1); }
    for (let y = 0; y < h; y += step) { sample(0, y); sample(w - 1, y); }
    const br = median(rs), bg = median(gs), bb = median(bs);
    const tol = (0.04 + threshold * 0.5) * 441.67;
    const tol2 = tol * tol;
    const bgPixel = (i: number) => {
      const o = i * 4;
      const dr = data[o] - br, dg = data[o + 1] - bg, db = data[o + 2] - bb;
      return dr * dr + dg * dg + db * db <= tol2;
    };
    const filled = new Uint8Array(n);
    const queue = new Int32Array(n);
    let head = 0, tail = 0;
    const push = (i: number) => { if (!filled[i] && bgPixel(i)) { filled[i] = 1; queue[tail++] = i; } };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
    for (let i = 0; i < n; i++) if (filled[i]) mask[i] = 0;
  }
  if (mode !== "none" && mode !== "alpha" && feather > 0) boxBlur(mask, w, h, feather * Math.max(w, h) * 0.02, 2);
  return mask;
}

/** Chamfer (3-4) distance to the nearest zero pixel; outside the image counts as zero. */
export function boundaryDistance(subject: Float32Array, w: number, h: number): Float32Array {
  const d = new Float32Array(w * h);
  const INF = 1e9;
  for (let i = 0; i < d.length; i++) d[i] = subject[i] > 0.5 ? INF : 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      const n = y > 0 ? d[i - w] : 0, wv = x > 0 ? d[i - 1] : 0, nw = y > 0 && x > 0 ? d[i - w - 1] : 0, ne = y > 0 && x < w - 1 ? d[i - w + 1] : 0;
      d[i] = Math.min(d[i], n + 3, wv + 3, nw + 4, ne + 4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      const s = y < h - 1 ? d[i + w] : 0, e = x < w - 1 ? d[i + 1] : 0, se = y < h - 1 && x < w - 1 ? d[i + w + 1] : 0, sw = y < h - 1 && x > 0 ? d[i + w - 1] : 0;
      d[i] = Math.min(d[i], s + 3, e + 3, se + 4, sw + 4);
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i] / 3;
  return d;
}

/** Deterministic k-means on a subsample of the subject's colours. Returns region ids per pixel (0 = background). */
function colourRegions(img: RGBAImage, subject: Float32Array, k: number, seed: number): Uint8Array {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const out = new Uint8Array(n);
  const regions = Math.max(1, Math.min(12, Math.round(k)));
  const picks: number[] = [];
  const stride = Math.max(1, Math.floor(n / 4096));
  for (let i = (seed >>> 0) % stride; i < n; i += stride) if (subject[i] > 0.5) picks.push(i);
  if (picks.length === 0) return out;
  const cx = new Float32Array(regions), cy = new Float32Array(regions), cz = new Float32Array(regions);
  const col = (i: number, c: number) => data[i * 4 + c];
  // Farthest-first initialisation (deterministic).
  cx[0] = col(picks[0], 0); cy[0] = col(picks[0], 1); cz[0] = col(picks[0], 2);
  for (let c = 1; c < regions; c++) {
    let best = -1, bestD = -1;
    for (const p of picks) {
      let dMin = 1e18;
      for (let q = 0; q < c; q++) { const dr = col(p, 0) - cx[q], dg = col(p, 1) - cy[q], db = col(p, 2) - cz[q]; dMin = Math.min(dMin, dr * dr + dg * dg + db * db); }
      if (dMin > bestD) { bestD = dMin; best = p; }
    }
    cx[c] = col(best, 0); cy[c] = col(best, 1); cz[c] = col(best, 2);
  }
  const sx = new Float64Array(regions), sy = new Float64Array(regions), sz = new Float64Array(regions), cnt = new Uint32Array(regions);
  for (let iter = 0; iter < 6; iter++) {
    sx.fill(0); sy.fill(0); sz.fill(0); cnt.fill(0);
    for (const p of picks) {
      let b = 0, bd = 1e18;
      for (let c = 0; c < regions; c++) { const dr = col(p, 0) - cx[c], dg = col(p, 1) - cy[c], db = col(p, 2) - cz[c], dd = dr * dr + dg * dg + db * db; if (dd < bd) { bd = dd; b = c; } }
      sx[b] += col(p, 0); sy[b] += col(p, 1); sz[b] += col(p, 2); cnt[b]++;
    }
    for (let c = 0; c < regions; c++) if (cnt[c]) { cx[c] = sx[c] / cnt[c]; cy[c] = sy[c] / cnt[c]; cz[c] = sz[c] / cnt[c]; }
  }
  // Order regions by luminance so ids are stable and meaningful (1 = darkest).
  const order = Array.from({ length: regions }, (_, c) => c).sort((a, b) => cx[a] * 0.2126 + cy[a] * 0.7152 + cz[a] * 0.0722 - (cx[b] * 0.2126 + cy[b] * 0.7152 + cz[b] * 0.0722));
  const rank = new Uint8Array(regions);
  order.forEach((c, r) => { rank[c] = r + 1; });
  for (let i = 0; i < n; i++) {
    if (subject[i] <= 0.5) continue;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    let best = 0, bd = 1e18;
    for (let c = 0; c < regions; c++) { const dr = r - cx[c], dg = g - cy[c], db = b - cz[c], dd = dr * dr + dg * dg + db * db; if (dd < bd) { bd = dd; best = c; } }
    out[i] = rank[best];
  }
  return out;
}

export function analyzeImage(img: RGBAImage, cfg: AnalysisConfig): AnalysisMaps {
  const { width: w, height: h, data } = img;
  const n = w * h;
  const luma = new Float32Array(n), sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
    luma[i] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat[i] = mx > 1e-4 ? (mx - mn) / mx : 0;
  }
  const subject = buildSubject(img, luma, cfg);

  // Mean subject colour and chroma distinctiveness.
  let mr = 0, mg = 0, mb = 0, wsum = 0;
  for (let i = 0; i < n; i++) { const m = subject[i]; if (m > 0) { mr += data[i * 4] * m; mg += data[i * 4 + 1] * m; mb += data[i * 4 + 2] * m; wsum += m; } }
  const mean: [number, number, number] = wsum > 0 ? [mr / wsum, mg / wsum, mb / wsum] : [128, 128, 128];
  const chroma = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dr = data[i * 4] - mean[0], dg = data[i * 4 + 1] - mean[1], db = data[i * 4 + 2] - mean[2];
    chroma[i] = Math.sqrt(dr * dr + dg * dg + db * db) / 441.67;
  }
  normalizeBy(chroma, percentile(chroma, 0.97));

  // Edges: Sobel on luma plus a colour term, then the subject silhouette.
  const edge = new Float32Array(n);
  const at = (x: number, y: number) => luma[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      edge[y * w + x] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  normalizeBy(edge, percentile(edge, 0.98));
  const maskEdge = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const gx = (x < w - 1 ? subject[i + 1] : subject[i]) - (x > 0 ? subject[i - 1] : subject[i]);
      const gy = (y < h - 1 ? subject[i + w] : subject[i]) - (y > 0 ? subject[i - w] : subject[i]);
      maskEdge[i] = Math.min(1, Math.sqrt(gx * gx + gy * gy) * 2);
    }
  }
  for (let i = 0; i < n; i++) edge[i] = Math.max(edge[i], maskEdge[i]);

  // Local detail: standard deviation of luminance in a small window (integral images).
  const detail = new Float32Array(n);
  const iw = w + 1;
  const sum = new Float64Array(iw * (h + 1)), sum2 = new Float64Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0, rs2 = 0;
    for (let x = 0; x < w; x++) {
      const v = luma[y * w + x];
      rs += v; rs2 += v * v;
      sum[(y + 1) * iw + x + 1] = sum[y * iw + x + 1] + rs;
      sum2[(y + 1) * iw + x + 1] = sum2[y * iw + x + 1] + rs2;
    }
  }
  const r = Math.max(2, Math.round(Math.max(w, h) / 200));
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const s = sum[y1 * iw + x1] - sum[y0 * iw + x1] - sum[y1 * iw + x0] + sum[y0 * iw + x0];
      const s2 = sum2[y1 * iw + x1] - sum2[y0 * iw + x1] - sum2[y1 * iw + x0] + sum2[y0 * iw + x0];
      const m = s / area;
      detail[y * w + x] = Math.sqrt(Math.max(0, s2 / area - m * m));
    }
  }
  normalizeBy(detail, percentile(detail, 0.98));

  const dist = boundaryDistance(subject, w, h);
  const region = colourRegions(img, subject, cfg.regions, cfg.seed);
  return { width: w, height: h, luma, sat, edge, detail, chroma, subject, dist, region, mean };
}
