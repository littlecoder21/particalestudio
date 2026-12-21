/**
 * Particle correspondence for image-to-image morphing.
 * Strategies: nearest (shortest flights), spatial (keeps relative layout), color (similar colours pair up),
 * feature (edges to edges, shadows to shadows), random (artistic scramble).
 *
 * Every particle of the source cloud A must be told which particle of the target cloud B it flies to. The matching is a
 * recursive median-split transport: both clouds are cut along their widest feature axis in proportion to their sizes,
 * and the halves are matched recursively. For equal counts the result is a one-to-one assignment with short, non-crossing
 * flights; for different counts every B particle is used a nearly equal number of times.
 */
import { Rng } from "../../studio3d/math";
import { acquireBuffer } from "../core/ParticleBuffer";
import type { ParticleBuffer } from "../core/ParticleBuffer";
import type { MorphMapping } from "../core/types";

/** Feature vectors, K floats per particle, scaled so one unit means "about as far apart as the image is wide". */
export function featuresFor(b: ParticleBuffer, mapping: MorphMapping): { data: Float32Array; k: number } {
  const n = b.count;
  if (mapping === "color") {
    const data = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { data[i * 3] = b.color[i * 4] / 255; data[i * 3 + 1] = b.color[i * 4 + 1] / 255; data[i * 3 + 2] = b.color[i * 4 + 2] / 255; }
    return { data, k: 3 };
  }
  if (mapping === "feature") {
    const data = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      data[i * 6] = b.x[i] * 0.5; data[i * 6 + 1] = b.y[i] * 0.5; data[i * 6 + 2] = b.luma[i] * 0.45; data[i * 6 + 3] = b.edge[i] * 0.4;
      data[i * 6 + 4] = (b.color[i * 4] - b.color[i * 4 + 2]) / 255 * 0.3; data[i * 6 + 5] = b.depth[i] * 0.2;
    }
    return { data, k: 6 };
  }
  const data = new Float32Array(n * 2);
  if (mapping === "spatial") {
    // Layout-preserving: each cloud is normalised to its own bounding box, so a particle keeps its relative place in the picture.
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x0 = Math.min(x0, b.x[i]); x1 = Math.max(x1, b.x[i]); y0 = Math.min(y0, b.y[i]); y1 = Math.max(y1, b.y[i]); }
    const sx = 1 / Math.max(1e-6, x1 - x0), sy = 1 / Math.max(1e-6, y1 - y0);
    for (let i = 0; i < n; i++) { data[i * 2] = (b.x[i] - x0) * sx; data[i * 2 + 1] = (b.y[i] - y0) * sy; }
    return { data, k: 2 };
  }
  for (let i = 0; i < n; i++) { data[i * 2] = b.x[i]; data[i * 2 + 1] = b.y[i]; }
  return { data, k: 2 };
}

/** Partially sorts idx[lo..hi) so that the element at `nth` is in its sorted place with respect to feature axis `axis`. */
function select(idx: Int32Array, lo: number, hi: number, nth: number, data: Float32Array, k: number, axis: number): void {
  let l = lo, r = hi - 1;
  while (l < r) {
    const pivot = data[idx[(l + r) >> 1] * k + axis];
    let i = l, j = r;
    while (i <= j) {
      while (data[idx[i] * k + axis] < pivot) i++;
      while (data[idx[j] * k + axis] > pivot) j--;
      if (i <= j) { const t = idx[i]; idx[i] = idx[j]; idx[j] = t; i++; j--; }
    }
    if (nth <= j) r = j; else if (nth >= i) l = i; else return;
  }
}

function widestAxis(idx: Int32Array, lo: number, hi: number, data: Float32Array, k: number): number {
  let best = 0, bestSpan = -1;
  const step = Math.max(1, Math.floor((hi - lo) / 64));
  for (let a = 0; a < k; a++) {
    let mn = Infinity, mx = -Infinity;
    for (let i = lo; i < hi; i += step) { const v = data[idx[i] * k + a]; if (v < mn) mn = v; if (v > mx) mx = v; }
    if (mx - mn > bestSpan) { bestSpan = mx - mn; best = a; }
  }
  return best;
}

/** For every A particle, the index of the B particle it is matched with. */
export function transportMatch(fa: Float32Array, na: number, fb: Float32Array, nb: number, k: number): Int32Array {
  const ia = new Int32Array(na), ib = new Int32Array(nb);
  for (let i = 0; i < na; i++) ia[i] = i;
  for (let i = 0; i < nb; i++) ib[i] = i;
  const out = new Int32Array(na);
  // Explicit stack instead of recursion: depth is log2(n) but ranges are many.
  const stack: number[] = [0, na, 0, nb];
  while (stack.length) {
    const hb = stack.pop()!, lb = stack.pop()!, ha = stack.pop()!, la = stack.pop()!;
    const ca = ha - la, cb = hb - lb;
    if (ca <= 0) continue;
    if (cb <= 0) continue;
    if (ca <= 6 || cb <= 1) {
      for (let i = 0; i < ca; i++) out[ia[la + i]] = ib[lb + Math.min(cb - 1, Math.floor((i * cb) / ca))];
      continue;
    }
    // Cut along the axis where the combined spread is widest.
    const axisA = widestAxis(ia, la, ha, fa, k), axisB = widestAxis(ib, lb, hb, fb, k);
    // Matching on a shared axis keeps halves comparable; prefer the axis that is widest for the larger cloud.
    const axis = ca >= cb ? axisA : axisB;
    const midA = la + (ca >> 1);
    const midB = lb + Math.max(1, Math.min(cb - 1, Math.round((cb * (midA - la)) / ca)));
    select(ia, la, ha, midA, fa, k, axis);
    select(ib, lb, hb, midB, fb, k, axis);
    stack.push(la, midA, lb, midB, midA, ha, midB, hb);
  }
  return out;
}

/** Maps each particle of `a` to a particle of `b`. */
export function mapParticles(a: ParticleBuffer, b: ParticleBuffer, mapping: MorphMapping, seed: number): Int32Array {
  const na = a.count, nb = b.count;
  if (na === 0 || nb === 0) return new Int32Array(na);
  if (mapping === "random") {
    const perm = new Int32Array(nb);
    for (let i = 0; i < nb; i++) perm[i] = i;
    const rng = new Rng((seed * 40503 + 7) >>> 0);
    for (let i = nb - 1; i > 0; i--) { const j = rng.int(i + 1); const t = perm[i]; perm[i] = perm[j]; perm[j] = t; }
    const out = new Int32Array(na);
    for (let i = 0; i < na; i++) out[i] = perm[Math.floor((i * nb) / na)];
    return out;
  }
  const fa = featuresFor(a, mapping), fb = featuresFor(b, mapping);
  return transportMatch(fa.data, na, fb.data, nb, fa.k);
}

/** Rebuilds `b` so that its i-th particle is the one matched to a's i-th particle. */
export function alignTo(a: ParticleBuffer, b: ParticleBuffer, map: Int32Array, seed: number): ParticleBuffer {
  const n = a.count;
  const out = acquireBuffer(n);
  out.count = n;
  out.aspect = b.aspect;
  const used = new Uint16Array(b.count);
  for (let i = 0; i < n; i++) used[map[i]]++;
  const rng = new Rng((seed * 9973 + 3) >>> 0);
  for (let i = 0; i < n; i++) {
    const j = map[i];
    const shared = used[j] > 1;
    out.x[i] = b.x[j] + (shared ? (rng.next() - 0.5) * 0.004 : 0);
    out.y[i] = b.y[j] + (shared ? (rng.next() - 0.5) * 0.004 : 0);
    out.u[i] = b.u[j]; out.v[i] = b.v[j]; out.depth[i] = b.depth[j]; out.nx[i] = b.nx[j]; out.ny[i] = b.ny[j];
    out.color[i * 4] = b.color[j * 4]; out.color[i * 4 + 1] = b.color[j * 4 + 1]; out.color[i * 4 + 2] = b.color[j * 4 + 2]; out.color[i * 4 + 3] = b.color[j * 4 + 3];
    out.size[i] = b.size[j]; out.edge[i] = b.edge[j]; out.luma[i] = b.luma[j]; out.group[i] = b.group[j];
    out.rand[i * 3] = a.rand[i * 3]; out.rand[i * 3 + 1] = a.rand[i * 3 + 1]; out.rand[i * 3 + 2] = a.rand[i * 3 + 2];
  }
  return out;
}

/** Total flight distance of a mapping (used by tests and to choose between mappings). */
export function travelDistance(a: ParticleBuffer, b: ParticleBuffer, map: Int32Array): number {
  let total = 0;
  for (let i = 0; i < a.count; i++) total += Math.hypot(a.x[i] - b.x[map[i]], a.y[i] - b.y[map[i]]);
  return total / Math.max(1, a.count);
}
