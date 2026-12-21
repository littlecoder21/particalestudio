/**
 * Sampling algorithms.
 *
 * Two independent ideas are combined here, because the user picks both:
 *   • an importance map says WHERE particles are wanted (adaptive, edge, brightness, colour, detail weights);
 *   • a placement strategy says HOW they are laid out (uniform jitter, random, Poisson-disk blue noise, organic).
 * Strategies are mixed in proportion to their weights, so "edge-aware Poisson" or "random + organic" are just settings.
 */
import { Rng, fbm } from "../../studio3d/math";
import type { SamplingConfig } from "../core/types";
import { PLACEMENTS } from "../core/types";
import { boxBlur } from "./ImageAnalyzer";
import type { AnalysisMaps } from "./ImageAnalyzer";

export interface DensityField {
  width: number;
  height: number;
  /** Final per-pixel importance (0 outside the subject). */
  weights: Float32Array;
  /** A smoothed copy, used to size particles by local density. */
  smooth: Float32Array;
  /** Cumulative distribution of the weights (length n+1), for inverse-transform sampling. */
  cdf: Float64Array;
  total: number;
  /** Cumulative distribution of the subject mask alone (used by the uniform strategy). */
  maskCdf: Float64Array;
  maskTotal: number;
  /** Mean of the weights over subject pixels. */
  mean: number;
  /** Fraction of pixels that belong to the subject. */
  coverage: number;
}

export interface Points {
  /** Pixel coordinates, float, in [0, width) x [0, height). */
  px: Float32Array;
  py: Float32Array;
  n: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const positive = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);

function cumulative(values: Float32Array): { cdf: Float64Array; total: number } {
  const cdf = new Float64Array(values.length + 1);
  let acc = 0;
  for (let i = 0; i < values.length; i++) { acc += values[i]; cdf[i + 1] = acc; }
  return { cdf, total: acc };
}

/** Index of the pixel whose cumulative interval contains `target` (0..total). */
export function searchCdf(cdf: Float64Array, target: number): number {
  let lo = 0, hi = cdf.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cdf[mid + 1] <= target) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** Builds the importance map from the analysis maps and the user's weights. */
export function buildDensity(maps: AnalysisMaps, cfg: SamplingConfig): DensityField {
  const { width: w, height: h } = maps;
  const n = w * h;
  const imp = cfg.importance;
  const wBase = positive(imp.base), wAdaptive = positive(imp.adaptive), wEdge = positive(imp.edge), wBright = positive(imp.brightness), wColor = positive(imp.color), wDetail = positive(imp.detail);
  const edgeGain = 1 + positive(cfg.edgeDensity), detailGain = 1 + positive(cfg.detailPreservation);
  const contrast = Math.max(0, cfg.contrastSensitivity), gamma = 1 / Math.max(0.2, cfg.brightnessSensitivity);
  const dist = Math.max(0.2, cfg.densityDistribution);
  const weights = new Float32Array(n);
  let subjectSum = 0, subjectCount = 0;
  for (let i = 0; i < n; i++) {
    const m = maps.subject[i];
    if (m <= 0) continue;
    let L = clamp01(0.5 + (maps.luma[i] - 0.5) * contrast);
    L = Math.pow(L, gamma);
    if (cfg.invertBrightness) L = 1 - L;
    const adaptive = Math.pow(clamp01(0.55 * maps.detail[i] + 0.45 * maps.edge[i]), 0.8);
    const C = 0.6 * maps.chroma[i] + 0.4 * maps.sat[i];
    let v = wBase + wAdaptive * adaptive + wEdge * edgeGain * maps.edge[i] + wBright * L + wColor * C + wDetail * detailGain * maps.detail[i];
    v = dist === 1 ? v : Math.pow(v, dist);
    v *= m;
    weights[i] = v;
    subjectSum += v;
    subjectCount++;
  }
  // Nothing to sample (everything masked): fall back to the whole frame so the user still sees something.
  if (subjectSum <= 0) { weights.fill(1); subjectSum = n; subjectCount = n; }
  const mean = subjectSum / Math.max(1, subjectCount);
  const smooth = weights.slice();
  boxBlur(smooth, w, h, Math.max(1, Math.round(Math.max(w, h) / 256)), 2);
  const { cdf, total } = cumulative(weights);
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = weights[i] > 0 ? Math.max(0.05, maps.subject[i]) : 0;
  const { cdf: maskCdf, total: maskTotal } = cumulative(mask);
  return { width: w, height: h, weights, smooth, cdf, total, maskCdf, maskTotal, mean, coverage: subjectCount / n };
}

function newPoints(n: number): Points {
  return { px: new Float32Array(n), py: new Float32Array(n), n: 0 };
}

function drawFrom(cdf: Float64Array, total: number, w: number, rng: Rng, out: Points): void {
  const i = searchCdf(cdf, rng.next() * total);
  out.px[out.n] = (i % w) + rng.next();
  out.py[out.n] = Math.floor(i / w) + rng.next();
  out.n++;
}

/** Jittered grid over the subject: even coverage that ignores importance. */
export function placeUniform(f: DensityField, count: number, rng: Rng, jitter: number): Points {
  const out = newPoints(count);
  if (count <= 0) return out;
  const { width: w, height: h } = f;
  const cell = Math.max(0.05, Math.sqrt((f.coverage * w * h) / count));
  const gw = Math.ceil(w / cell), gh = Math.ceil(h / cell);
  const j = 0.35 + 0.65 * jitter;
  const cells: number[] = [];
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) cells.push(gy * gw + gx);
  for (let i = cells.length - 1; i > 0; i--) { const k = rng.int(i + 1); const t = cells[i]; cells[i] = cells[k]; cells[k] = t; }
  for (const c of cells) {
    if (out.n >= count) break;
    const x = ((c % gw) + 0.5 + (rng.next() - 0.5) * j) * cell, y = (Math.floor(c / gw) + 0.5 + (rng.next() - 0.5) * j) * cell;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    if (f.weights[Math.floor(y) * w + Math.floor(x)] <= 0) continue;
    out.px[out.n] = x; out.py[out.n] = y; out.n++;
  }
  while (out.n < count) drawFrom(f.maskCdf, f.maskTotal, w, rng, out);
  return out;
}

/** White-noise draws from the importance map. */
export function placeRandom(f: DensityField, count: number, rng: Rng): Points {
  const out = newPoints(count);
  while (out.n < count) drawFrom(f.cdf, f.total, f.width, rng, out);
  return out;
}

/**
 * Density-weighted blue noise by best-candidate selection (Mitchell): each new point is the candidate, out of k drawn
 * from the importance map, that lies farthest from every existing point. Points keep their insertion order, so any prefix
 * of the result is itself a well-spaced, thinner version of the whole.
 */
export function placePoisson(f: DensityField, count: number, rng: Rng, spacing: number): Points {
  const out = newPoints(count);
  if (count <= 0) return out;
  const { width: w, height: h } = f;
  const mean = Math.sqrt((f.coverage * w * h) / count);
  const cell = Math.max(0.05, mean * Math.max(0.3, spacing));
  const gw = Math.max(1, Math.ceil(w / cell)), gh = Math.max(1, Math.ceil(h / cell));
  const head = new Int32Array(gw * gh).fill(-1);
  const next = new Int32Array(count);
  const k = count > 300_000 ? 3 : count > 100_000 ? 4 : 6;
  const cap = cell * cell;
  for (let i = 0; i < count; i++) {
    let bestX = 0, bestY = 0, bestD = -1;
    for (let c = 0; c < k; c++) {
      const idx = searchCdf(f.cdf, rng.next() * f.total);
      const x = (idx % w) + rng.next(), y = Math.floor(idx / w) + rng.next();
      const cx = Math.min(gw - 1, Math.floor(x / cell)), cy = Math.min(gh - 1, Math.floor(y / cell));
      let nearest = cap;
      for (let oy = Math.max(0, cy - 1); oy <= Math.min(gh - 1, cy + 1); oy++) {
        for (let ox = Math.max(0, cx - 1); ox <= Math.min(gw - 1, cx + 1); ox++) {
          for (let p = head[oy * gw + ox]; p >= 0; p = next[p]) {
            const dx = out.px[p] - x, dy = out.py[p] - y, d = dx * dx + dy * dy;
            if (d < nearest) nearest = d;
          }
        }
      }
      if (nearest > bestD) { bestD = nearest; bestX = x; bestY = y; }
      if (bestD >= cap) break;
    }
    out.px[i] = bestX; out.py[i] = bestY; out.n = i + 1;
    const cx = Math.min(gw - 1, Math.floor(bestX / cell)), cy = Math.min(gh - 1, Math.floor(bestY / cell));
    next[i] = head[cy * gw + cx];
    head[cy * gw + cx] = i;
  }
  return out;
}

/** Irregular, grainy clouds: importance sampling modulated by noise patches, then displaced by a warped noise field. */
export function placeOrganic(f: DensityField, count: number, rng: Rng, randomness: number, seed: number): Points {
  const out = newPoints(count);
  const { width: w, height: h } = f;
  const scale = Math.max(w, h);
  const patch = 5 + randomness * 5;
  const sigma = (0.45 + 1.4 * randomness) * (scale / 768);
  const s1 = (seed % 997) * 0.173;
  let attempts = 0;
  const maxAttempts = count * 8 + 1000;
  while (out.n < count) {
    const idx = searchCdf(f.cdf, rng.next() * f.total);
    const x = (idx % w) + rng.next(), y = Math.floor(idx / w) + rng.next();
    attempts++;
    const m = 0.28 + 1.1 * fbm((x / scale) * patch + s1, (y / scale) * patch, 2.5);
    if (attempts < maxAttempts && rng.next() > m) continue;
    const wx = (fbm((x / scale) * 9 + 11.3 + s1, (y / scale) * 9, 0.7) - 0.5) * 6 * randomness * (scale / 768);
    const wy = (fbm((x / scale) * 9 + 4.1, (y / scale) * 9 + 20.2 + s1, 1.9) - 0.5) * 6 * randomness * (scale / 768);
    const gx = (rng.next() + rng.next() - 1) * sigma, gy = (rng.next() + rng.next() - 1) * sigma;
    out.px[out.n] = Math.min(w - 1e-3, Math.max(0, x + wx + gx));
    out.py[out.n] = Math.min(h - 1e-3, Math.max(0, y + wy + gy));
    out.n++;
  }
  return out;
}

/** Splits `total` into integer parts proportional to `weights` (largest remainder), always summing to total. */
export function splitCount(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + positive(b), 0);
  if (sum <= 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const raw = weights.map((v) => (positive(v) / sum) * total);
  const base = raw.map(Math.floor);
  let rest = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, r: v - Math.floor(v) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (const { i } of order) { if (rest <= 0) break; base[i]++; rest--; }
  return base;
}

/** Runs the enabled placement strategies in proportion to their weights and returns exactly `count` points. */
export function placePoints(f: DensityField, count: number, cfg: SamplingConfig): { points: Points; progressive: boolean } {
  const weights = PLACEMENTS.map((p) => positive(cfg.placement[p]));
  const parts = splitCount(count, weights.some((v) => v > 0) ? weights : [0, 0, 1, 0]);
  const pieces: Points[] = [];
  PLACEMENTS.forEach((kind, i) => {
    const n = parts[i];
    if (n <= 0) return;
    const rng = new Rng((cfg.seed * 7919 + i * 104729 + 1) >>> 0);
    if (kind === "uniform") pieces.push(placeUniform(f, n, rng, cfg.randomness));
    else if (kind === "random") pieces.push(placeRandom(f, n, rng));
    else if (kind === "poisson") pieces.push(placePoisson(f, n, rng, cfg.spacing));
    else pieces.push(placeOrganic(f, n, rng, cfg.randomness, cfg.seed));
  });
  const out = newPoints(count);
  for (const p of pieces) { out.px.set(p.px.subarray(0, p.n), out.n); out.py.set(p.py.subarray(0, p.n), out.n); out.n += p.n; }
  // A single Poisson layer keeps its progressive order; everything else is shuffled so prefixes stay evenly thinned.
  const progressive = pieces.length === 1 && parts[PLACEMENTS.indexOf("poisson")] === count;
  if (!progressive) {
    const rng = new Rng((cfg.seed * 31 + 17) >>> 0);
    for (let i = out.n - 1; i > 0; i--) {
      const j = rng.int(i + 1);
      const tx = out.px[i], ty = out.py[i];
      out.px[i] = out.px[j]; out.py[i] = out.py[j]; out.px[j] = tx; out.py[j] = ty;
    }
  }
  return { points: out, progressive };
}
