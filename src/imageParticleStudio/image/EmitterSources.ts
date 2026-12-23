/**
 * Launch-point pool for the particle emitter.
 *
 * The emitter does not simulate anything. It replays a fixed pool of "launch points" forever, and the vertex shader computes
 * where each one is at any time. This module picks that pool on the CPU, once per source change (never per frame):
 *
 *  - every image particle gets a weight (edge / all / bright / dark, optionally biased to the side that faces the flight
 *    direction), and the pool is drawn from those weights with replacement and a seeded generator, so any prefix of the pool is
 *    itself a fair sample (level of detail just draws fewer of them);
 *  - the outward silhouette normal of each launch point comes from a coarse, blurred density grid of the image particles
 *    (the negative gradient of "how much image is here"), so "edges" emission fans out of the outline of any subject.
 *
 * Pure and deterministic: the same buffer, settings and seed always yield the same pool.
 */
import type { ParticleBuffer } from "../core/ParticleBuffer";
import { STATIC_STRIDE } from "../core/ParticleBuffer";
import { areaWeight } from "../core/area";
import { EMITTER_MAX_COUNT, EMITTER_MIN_COUNT } from "../core/emitter";
import type { Emitter } from "../core/types";

export interface EmitterPool {
  /** Number of launch points. */
  count: number;
  /** Interleaved like the image particles (STATIC_STRIDE floats), so the same attribute layout and colour pipeline apply. */
  stat: Float32Array;
  color: Uint8Array;
  /** (outward normal x, outward normal y, source particle index, 0) per launch point. */
  extra: Float32Array;
}

const GRID = 96;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

export interface NormalField {
  /** Outward unit normal for any image-space point. */
  at(x: number, y: number, out: [number, number]): void;
  cx: number;
  cy: number;
}

/** Blurred density grid of the image particles and its (negative) gradient, with a radial fallback inside flat regions. */
export function buildNormalField(b: ParticleBuffer): NormalField {
  const n = b.count;
  const aspect = Math.max(0.05, b.aspect);
  const G = GRID;
  let rho: Float32Array = new Float32Array(G * G);
  let cx = 0, cy = 0, wsum = 0;
  const cellOf = (x: number, y: number): [number, number] => [
    Math.min(G - 1, Math.max(0, Math.floor((x / aspect * 0.5 + 0.5) * G))),
    Math.min(G - 1, Math.max(0, Math.floor((y * 0.5 + 0.5) * G))),
  ];
  for (let i = 0; i < n; i++) {
    const a = b.color[i * 4 + 3] / 255;
    if (a < 0.02) continue;
    const [gx, gy] = cellOf(b.x[i], b.y[i]);
    rho[gy * G + gx] += a;
    cx += b.x[i] * a; cy += b.y[i] * a; wsum += a;
  }
  if (wsum > 0) { cx /= wsum; cy /= wsum; }
  // Two box-blur passes (radius 2) in both axes ≈ a Gaussian that smooths away the sampling grain.
  const blur = (src: Float32Array): Float32Array => {
    const tmp = new Float32Array(G * G), out = new Float32Array(G * G);
    const R = 2, norm = 1 / (2 * R + 1);
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += src[y * G + Math.min(G - 1, Math.max(0, x + k))];
      tmp[y * G + x] = s * norm;
    }
    for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
      let s = 0;
      for (let k = -R; k <= R; k++) s += tmp[Math.min(G - 1, Math.max(0, y + k)) * G + x];
      out[y * G + x] = s * norm;
    }
    return out;
  };
  rho = blur(blur(rho));
  const nx = new Float32Array(G * G), ny = new Float32Array(G * G);
  const cellW = (2 * aspect) / G, cellH = 2 / G;
  let gmax = 1e-9;
  const at = (x: number, y: number): number => rho[Math.min(G - 1, Math.max(0, y)) * G + Math.min(G - 1, Math.max(0, x))];
  for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) {
    const gx = (at(x + 1, y) - at(x - 1, y)) / (2 * cellW);
    const gy = (at(x, y + 1) - at(x, y - 1)) / (2 * cellH);
    nx[y * G + x] = -gx; ny[y * G + x] = -gy;
    gmax = Math.max(gmax, Math.hypot(gx, gy));
  }
  const field: NormalField = {
    cx, cy,
    at(x, y, out) {
      const [gx, gy] = cellOf(x, y);
      const i = gy * G + gx;
      let vx = nx[i] / gmax, vy = ny[i] / gmax;
      // Inside flat regions the gradient vanishes: lean on the direction away from the centre of mass instead.
      const rx = x - cx, ry = y - cy, rl = Math.hypot(rx, ry) || 1;
      vx += (rx / rl) * 0.1; vy += (ry / rl) * 0.1;
      const l = Math.hypot(vx, vy) || 1;
      out[0] = vx / l; out[1] = vy / l;
    },
  };
  return field;
}

/** Weight of image particle `i` as a launch point (0 = never). */
function sourceWeight(b: ParticleBuffer, i: number, e: Emitter, nrm: [number, number], dir: [number, number] | null): number {
  const alpha = b.color[i * 4 + 3] / 255;
  if (alpha < 0.05) return 0;
  let w: number;
  if (e.source === "edge") w = 0.015 + Math.pow(b.edge[i], 1.4);
  else if (e.source === "bright") { const l = b.luma[i]; w = 0.01 + l * l; }
  else if (e.source === "dark") { const l = 1 - b.luma[i]; w = 0.01 + l * l; }
  else w = 1;
  if (dir && e.facing > 0.001) {
    const d = nrm[0] * dir[0] + nrm[1] * dir[1];
    // Particles on the side that faces the flight direction launch first and most; the far side is mostly hidden behind the subject.
    w *= (1 - e.facing) + e.facing * (0.04 + 0.96 * smooth(-0.35, 0.9, d));
  }
  return w * alpha;
}

export function clampEmitterCount(n: number): number {
  return Math.round(Math.min(EMITTER_MAX_COUNT, Math.max(EMITTER_MIN_COUNT, n)));
}

/**
 * Builds the pool for `buffer`. `seed` makes it reproducible. Returns null if the image has no usable particles.
 * Cost is O(source particles + pool) plus a 96×96 grid; it runs when the source changes, not per frame.
 */
export function buildEmitterPool(buffer: ParticleBuffer, emitter: Emitter, seed: number): EmitterPool | null {
  const n = buffer.count;
  if (n < 1) return null;
  const field = buildNormalField(buffer);
  const dir: [number, number] | null = emitter.direction === "angle" ? [Math.cos(emitter.angle), Math.sin(emitter.angle)] : null;
  const facingStrength = emitter.style === "peel" ? 1 : emitter.facing;
  const sourceEmitter = facingStrength === emitter.facing ? emitter : { ...emitter, facing: facingStrength };
  const cum = new Float64Array(n);
  const nrm: [number, number] = [0, 0];
  let total = 0;
  const needNormal = dir !== null && facingStrength > 0.001;
  const area = emitter.area;
  const inArea = (i: number): number => (area.shape === "all" ? 1 : areaWeight(area, buffer.u[i], buffer.v[i], buffer.aspect));
  // How much of the picture the area covers, measured without the facing bias: an area on the side the flow does not leave
  // from must still get its fair number of particles. Facing only shapes where they start inside the area.
  let whole = 0, chosen = 0;
  for (let i = 0; i < n; i++) {
    if (needNormal) field.at(buffer.x[i], buffer.y[i], nrm);
    const weight = needNormal ? sourceWeight(buffer, i, sourceEmitter, nrm, dir) : sourceWeight(buffer, i, emitter, nrm, null);
    const m = inArea(i);
    total += weight * m;
    cum[i] = total;
    if (area.shape !== "all") {
      const plain = needNormal ? sourceWeight(buffer, i, emitter, nrm, null) : weight;
      whole += plain;
      chosen += plain * m;
    }
  }
  if (!(total > 0)) {
    // Nothing matched (e.g. a transparent source, or "bright" on a black picture): use every visible particle of the area.
    total = 0;
    whole = 0;
    for (let i = 0; i < n; i++) {
      const visible = buffer.color[i * 4 + 3] > 12 ? 1 : 0;
      whole += visible;
      total += visible * inArea(i);
      cum[i] = total;
    }
    chosen = total;
    if (!(total > 0)) return null;
  }
  // A smaller area gets proportionally fewer particles, so the stream keeps its density instead of turning into a solid blob.
  const share = area.shape === "all" ? 1 : Math.min(1, Math.max(0.08, chosen / Math.max(1e-9, whole)));
  const M = clampEmitterCount(clampEmitterCount(emitter.count) * share);

  const rnd = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const stat = new Float32Array(M * STATIC_STRIDE);
  const color = new Uint8Array(M * 4);
  const extra = new Float32Array(M * 4);
  const o: [number, number] = [0, 0];
  for (let m = 0; m < M; m++) {
    const u = rnd() * total;
    // Binary search for the first cumulative weight above u.
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] > u) hi = mid; else lo = mid + 1;
    }
    const i = lo;
    const s = m * STATIC_STRIDE;
    stat[s] = buffer.x[i]; stat[s + 1] = buffer.y[i]; stat[s + 2] = buffer.depth[i]; stat[s + 3] = buffer.size[i];
    // Fresh random numbers per launch point: sources are drawn with replacement, and duplicates must not fly in lock-step.
    stat[s + 4] = rnd(); stat[s + 5] = rnd(); stat[s + 6] = rnd(); stat[s + 7] = buffer.edge[i];
    stat[s + 8] = buffer.nx[i]; stat[s + 9] = buffer.ny[i]; stat[s + 10] = buffer.group[i]; stat[s + 11] = buffer.luma[i];
    color[m * 4] = buffer.color[i * 4]; color[m * 4 + 1] = buffer.color[i * 4 + 1]; color[m * 4 + 2] = buffer.color[i * 4 + 2];
    color[m * 4 + 3] = Math.max(buffer.color[i * 4 + 3], 40);
    field.at(buffer.x[i], buffer.y[i], o);
    extra[m * 4] = o[0]; extra[m * 4 + 1] = o[1]; extra[m * 4 + 2] = i; extra[m * 4 + 3] = 0;
  }
  return { count: M, stat, color, extra };
}
