import { clamp, cross, dot, norm, sub } from "./math.js";
import { splitTri } from "./geometry.js";

/* Modifiers reshape a mesh that is already built: x,y,z,nx,ny,nz per vertex, three vertices per triangle.
   They run in the order of the stack. Points that share a position always move together, so nothing tears. */

/* the box around a mesh: centre, half sizes and the largest of them */
export function bounds(out) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < out.length; i += 6) for (let m = 0; m < 3; m++) {
    lo[m] = Math.min(lo[m], out[i + m]);
    hi[m] = Math.max(hi[m], out[i + m]);
  }
  const c = [0, 1, 2].map((m) => (lo[m] + hi[m]) / 2), h = [0, 1, 2].map((m) => (hi[m] - lo[m]) / 2 || 1e-6);
  return { c, h, r: Math.max(h[0], h[1], h[2]) };
}

/* two directions along the surface, so that first x second = the normal */
export function tangents(n) {
  const t = norm(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  return [t, cross(n, t)];
}

/* moves every vertex with fn(point) and turns its normal along with the surface */
export function deform(out, fn) {
  const e = 1e-4;
  for (let i = 0; i < out.length; i += 6) {
    const p = [out[i], out[i + 1], out[i + 2]], n = [out[i + 3], out[i + 4], out[i + 5]];
    const [t, s] = tangents(n);
    const q = fn(p);
    const a = sub(fn([p[0] + t[0] * e, p[1] + t[1] * e, p[2] + t[2] * e]), q);
    const b = sub(fn([p[0] + s[0] * e, p[1] + s[1] * e, p[2] + s[2] * e]), q);
    const m = cross(a, b), l = Math.hypot(m[0], m[1], m[2]);
    for (let k = 0; k < 3; k++) {
      out[i + k] = q[k];
      out[i + 3 + k] = l > 1e-14 ? m[k] / l : n[k];
    }
  }
}

/* numbers the distinct positions: ids[vertex] -> position */
export function weld(out) {
  const found = new Map(), ids = [];
  for (let i = 0; i < out.length; i += 6) {
    const key = `${Math.round(out[i] * 4000 + 0.137)},${Math.round(out[i + 1] * 4000 + 0.137)},${Math.round(out[i + 2] * 4000 + 0.137)}`;
    let id = found.get(key);
    if (id === undefined) found.set(key, (id = found.size));
    ids.push(id);
  }
  return { ids, count: found.size };
}

/* pushes the surface out by amount(point), along the direction shared by every face meeting there */
export function swell(out, amount) {
  const { ids, count } = weld(out), e = 1e-4;
  const sums = Array.from({ length: count }, () => [0, 0, 0]);
  for (let v = 0; v < ids.length; v++) for (let k = 0; k < 3; k++) sums[ids[v]][k] += out[v * 6 + 3 + k];
  const moves = [];
  for (let v = 0; v < ids.length; v++) {
    const i = v * 6, p = [out[i], out[i + 1], out[i + 2]], n = [out[i + 3], out[i + 4], out[i + 5]];
    let move = moves[ids[v]];
    if (!move) {
      const sum = sums[ids[v]], d = Math.hypot(sum[0], sum[1], sum[2]) > 1e-4 ? norm(sum) : n, s = amount(p);
      move = moves[ids[v]] = [p[0] + d[0] * s, p[1] + d[1] * s, p[2] + d[2] * s, s];
    }
    const [t, b] = tangents(n);
    const slopeT = (amount([p[0] + t[0] * e, p[1] + t[1] * e, p[2] + t[2] * e]) - move[3]) / e;
    const slopeB = (amount([p[0] + b[0] * e, p[1] + b[1] * e, p[2] + b[2] * e]) - move[3]) / e;
    const m = norm([n[0] - t[0] * slopeT - b[0] * slopeB, n[1] - t[1] * slopeT - b[1] * slopeB, n[2] - t[2] * slopeT - b[2] * slopeB]);
    for (let k = 0; k < 3; k++) {
      out[i + k] = move[k];
      out[i + 3 + k] = m[k];
    }
  }
}

/* smooth random field, 0..1 */
export function hashAt(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
export function noiseAt(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const ease = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const u = ease(x - xi), v = ease(y - yi), w = ease(z - zi);
  const face = (k) => mix(mix(hashAt(xi, yi, k), hashAt(xi + 1, yi, k), u), mix(hashAt(xi, yi + 1, k), hashAt(xi + 1, yi + 1, k), u), v);
  return mix(face(zi), face(zi + 1), w);
}

export function modTwist(out, axis, angle) {
  const { c, h } = bounds(out), u = (axis + 1) % 3, v = (axis + 2) % 3;
  deform(out, (p) => {
    const a = ((p[axis] - c[axis]) / (2 * h[axis])) * angle, cs = Math.cos(a), sn = Math.sin(a);
    const q = p.slice(), x = p[u] - c[u], y = p[v] - c[v];
    q[u] = c[u] + x * cs - y * sn;
    q[v] = c[v] + x * sn + y * cs;
    return q;
  });
}

/* curls the shape along `axis` through `angle` radians */
export function modBend(out, axis, angle) {
  if (Math.abs(angle) < 1e-3) return;
  const { c, h } = bounds(out), u = (axis + 1) % 3, radius = (2 * h[axis]) / angle;
  const side = Math.sign(radius), least = Math.abs(radius) * 0.25;
  deform(out, (p) => {
    /* distance from the centre of the curl. A thick shape would cross it and fold, so it only gets close */
    let reach = Math.abs(radius) - side * (p[u] - c[u]);
    if (reach < least) reach = least * Math.exp(reach / least - 1);
    const a = (p[axis] - c[axis]) / radius, x = side * reach;
    const q = p.slice();
    q[axis] = c[axis] + x * Math.sin(a);
    q[u] = c[u] + radius - x * Math.cos(a);
    return q;
  });
}

/* narrows (amount > 0) or widens the far end of `axis` */
export function modTaper(out, axis, amount) {
  const { c, h } = bounds(out), u = (axis + 1) % 3, v = (axis + 2) % 3;
  deform(out, (p) => {
    const k = Math.max(0.02, 1 - amount * clamp((p[axis] - c[axis]) / (2 * h[axis]) + 0.5, 0, 1));
    const q = p.slice();
    q[u] = c[u] + (p[u] - c[u]) * k;
    q[v] = c[v] + (p[v] - c[v]) * k;
    return q;
  });
}

export function modShear(out, axis, amount) {
  const { c } = bounds(out), u = (axis + 1) % 3;
  deform(out, (p) => {
    const q = p.slice();
    q[u] += (p[axis] - c[axis]) * amount;
    return q;
  });
}

export function modStretch(out, axis, factor, keep) {
  const { c } = bounds(out), side = keep ? 1 / Math.sqrt(factor) : 1;
  deform(out, (p) => p.map((x, m) => c[m] + (x - c[m]) * (m === axis ? factor : side)));
}

export function modSpherify(out, amount) {
  const { c } = bounds(out);
  let radius = 0;
  for (let i = 0; i < out.length; i += 6) radius += Math.hypot(out[i] - c[0], out[i + 1] - c[1], out[i + 2] - c[2]);
  radius /= out.length / 6 || 1;
  deform(out, (p) => {
    const d = sub(p, c), k = radius / (Math.hypot(d[0], d[1], d[2]) || 1);
    return p.map((x, m) => x + (c[m] + d[m] * k - x) * amount);
  });
}

export function modWave(out, axis, height, waves, phase) {
  const { c, h, r } = bounds(out), u = (axis + 1) % 3;
  deform(out, (p) => {
    const q = p.slice();
    q[u] += height * r * Math.sin(((p[axis] - c[axis]) / (2 * h[axis])) * waves * Math.PI * 2 + phase);
    return q;
  });
}

export function modInflate(out, amount) {
  const reach = amount * bounds(out).r;
  swell(out, () => reach);
}

export function modNoise(out, strength, scale, octaves, seed) {
  const { c, r } = bounds(out);
  swell(out, (p) => {
    let value = 0, gain = 1, total = 0, f = scale / r;
    for (let i = 0; i < octaves; i++) {
      value += gain * (noiseAt((p[0] - c[0]) * f + seed * 7.3, (p[1] - c[1]) * f + seed * 3.1, (p[2] - c[2]) * f + seed * 5.7) - 0.5);
      total += gain;
      gain *= 0.5;
      f *= 2.03;
    }
    return (value / total) * 2 * strength * r;
  });
}

/* a regular pattern pressed into the surface. 0 rings, 1 dimples, 2 ridges, 3 bumps */
export function modDisplace(out, pattern, strength, scale, axis) {
  const { c, r } = bounds(out), u = (axis + 1) % 3, v = (axis + 2) % 3, f = (scale * Math.PI) / r;
  swell(out, (p) => {
    const a = (p[axis] - c[axis]) * f, b = (p[u] - c[u]) * f, d = (p[v] - c[v]) * f;
    let s;
    if (pattern === 0) s = Math.sin(a);
    else if (pattern === 2) s = 1 - 2 * Math.sqrt(Math.sin(a * 0.5) ** 2 + 0.01);
    else {
      s = Math.sin(a) * Math.sin(b) * Math.sin(d);
      s = pattern === 1 ? -Math.abs(s) : Math.abs(s);
    }
    return s * strength * r;
  });
}

/* relaxes the surface towards the average of its neighbours, then shades it again */
export function modSmooth(out, strength, rounds) {
  const { ids, count } = weld(out);
  const at = Array.from({ length: count }, () => [0, 0, 0]), near = Array.from({ length: count }, () => new Set());
  const faces = Array.from({ length: count }, () => []);
  for (let v = 0; v < ids.length; v++) at[ids[v]] = [out[v * 6], out[v * 6 + 1], out[v * 6 + 2]];
  for (let t = 0; t < ids.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = ids[t + k], b = ids[t + ((k + 1) % 3)];
    if (a !== b) {
      near[a].add(b);
      near[b].add(a);
    }
    faces[a].push(t);
  }
  for (let pass = 0; pass < rounds; pass++) {
    const next = at.map((p, i) => {
      if (!near[i].size) return p;
      const sum = [0, 0, 0];
      for (const j of near[i]) for (let m = 0; m < 3; m++) sum[m] += at[j][m];
      return p.map((x, m) => x + (sum[m] / near[i].size - x) * strength);
    });
    for (let i = 0; i < count; i++) at[i] = next[i];
  }
  const flat = new Map();
  for (let t = 0; t < ids.length; t += 3) {
    const [a, b, c] = [at[ids[t]], at[ids[t + 1]], at[ids[t + 2]]];
    flat.set(t, cross(sub(b, a), sub(c, a)));
  }
  for (let v = 0; v < ids.length; v++) {
    const own = flat.get(v - (v % 3)), length = Math.hypot(own[0], own[1], own[2]), sum = [0, 0, 0];
    for (const t of faces[ids[v]]) {
      const n = flat.get(t);
      /* faces turned far away stay a crease */
      if (dot(n, own) > 0.3 * length * Math.hypot(n[0], n[1], n[2])) for (let m = 0; m < 3; m++) sum[m] += n[m];
    }
    const l = Math.hypot(sum[0], sum[1], sum[2]);
    for (let m = 0; m < 3; m++) {
      out[v * 6 + m] = at[ids[v]][m];
      if (l > 1e-12) out[v * 6 + 3 + m] = sum[m] / l;
    }
  }
}

/* more, smaller triangles: the modifiers after this one bend more smoothly. `edge` is a share of the size */
export function modSubdivide(out, edge) {
  const h = bounds(out).r * edge, old = out.slice();
  out.length = 0;
  for (let t = 0; t < old.length; t += 18) splitTri(out, old.slice(t, t + 6), old.slice(t + 6, t + 12), old.slice(t + 12, t + 18), h);
  /* halfway normals come out shorter than one */
  for (let i = 3; i < out.length; i += 6) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    for (let m = 0; m < 3; m++) out[i + m] /= l;
  }
}
