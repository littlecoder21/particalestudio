import { clamp, cross, dot, norm, sub } from "./math.js";

/* Every family appends triangles to `out` as x,y,z,nx,ny,nz per vertex. Winding is fixed from the normals. */
export function tri(out, a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
  if (fx * fx + fy * fy + fz * fz < 1e-14) return;
  const flip = fx * (a[3] + b[3] + c[3]) + fy * (a[4] + b[4] + c[4]) + fz * (a[5] + b[5] + c[5]) < 0;
  const second = flip ? c : b, third = flip ? b : c;
  out.push(a[0], a[1], a[2], a[3], a[4], a[5]);
  out.push(second[0], second[1], second[2], second[3], second[4], second[5]);
  out.push(third[0], third[1], third[2], third[3], third[4], third[5]);
}
export function stitch(out, rows) {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    for (let j = 1; j < a.length; j++) {
      tri(out, a[j - 1], b[j - 1], b[j]);
      tri(out, a[j - 1], b[j], a[j]);
    }
  }
}
export function grid(out, nu, nv, fn) {
  const rows = [];
  for (let i = 0; i <= nu; i++) {
    const row = [];
    for (let j = 0; j <= nv; j++) row.push(fn(i / nu, j / nv));
    rows.push(row);
  }
  stitch(out, rows);
}
/* split a triangle into k*k smaller ones so soft materials have vertices to move */
export function subTri(out, a, b, c) {
  const edge = Math.max(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]), Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
  const k = clamp(Math.ceil(edge / 0.09), 1, 12);
  const at = (i, j) => a.map((x, n) => x + ((b[n] - x) * i) / k + ((c[n] - x) * j) / k);
  for (let i = 0; i < k; i++) for (let j = 0; j < k - i; j++) {
    tri(out, at(i, j), at(i + 1, j), at(i, j + 1));
    if (i + j < k - 1) tri(out, at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
  }
}

/* rounded box: half sizes and corner radius */
export function box(out, hx, hy, hz, r) {
  const h = [hx, hy, hz], n = 40, k = 10;
  const coord = (i, H) => (i < k ? -H + (r * i) / k : i > n - k ? H - (r * (n - i)) / k : -H + r + ((2 * H - 2 * r) * (i - k)) / (n - 2 * k));
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const a = (axis + 1) % 3, b = (axis + 2) % 3;
    grid(out, n, n, (u, v) => {
      const p = [0, 0, 0];
      p[axis] = s * h[axis];
      p[a] = coord(Math.round(u * n), h[a]);
      p[b] = coord(Math.round(v * n), h[b]);
      const q = p.map((x, m) => clamp(x, r - h[m], h[m] - r));
      const d = norm(sub(p, q));
      return [q[0] + d[0] * r, q[1] + d[1] * r, q[2] + d[2] * r, d[0], d[1], d[2]];
    });
  }
}

/* surface of revolution around Y. `points` are [radius, height] from bottom to top. */
export function lathe(out, points) {
  const segs = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy);
    if (l > 1e-6) segs.push({ a, b, n: [dy / l, -dr / l], l });
  }
  const smooth = (p, q) => {
    if (!q || p.n[0] * q.n[0] + p.n[1] * q.n[1] < 0.6) return p.n;
    const x = p.n[0] + q.n[0], y = p.n[1] + q.n[1], l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  segs.forEach((s, i) => {
    const n0 = smooth(s, segs[i - 1]), n1 = smooth(s, segs[i + 1]);
    const steps = Math.ceil(s.l / 0.05);
    grid(out, steps, 72, (u, v) => {
      const a = v * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
      const r = s.a[0] + (s.b[0] - s.a[0]) * u, y = s.a[1] + (s.b[1] - s.a[1]) * u;
      const nr = n0[0] + (n1[0] - n0[0]) * u, ny = n0[1] + (n1[1] - n0[1]) * u, l = Math.hypot(nr, ny) || 1;
      return [r * c, y, r * d, (nr / l) * c, ny / l, (nr / l) * d];
    });
  });
}

/* flat-faced solid from vertices and convex faces */
export function poly(out, verts, faces) {
  for (const f of faces) for (let i = 1; i < f.length - 1; i++) {
    const p = [verts[f[0]], verts[f[i]], verts[f[i + 1]]];
    let n = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])));
    if (dot(n, p[0]) < 0) n = [-n[0], -n[1], -n[2]];
    subTri(out, [...p[0], ...n], [...p[1], ...n], [...p[2], ...n]);
  }
}

/* per-vertex edge normals and miter offsets of a counter-clockwise outline */
export function miters(loop) {
  const len = loop.length;
  const edge = loop.map((p, i) => {
    const q = loop[(i + 1) % len], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  });
  const miter = loop.map((p, i) => {
    const a = edge[(i + len - 1) % len], c = edge[i], k = Math.max(0.5, 1 + a[0] * c[0] + a[1] * c[1]);
    return [(a[0] + c[0]) / k, (a[1] + c[1]) / k];
  });
  return { edge, miter };
}

/* bevelled extrusion of an outline; `cap` holds triangle indices of the inset outline */
export function extrude(out, loop, depth, bevel, cap) {
  const len = loop.length, { edge, miter } = miters(loop);
  const normalAt = (i, e) => {
    const a = edge[(i + len - 1) % len], c = edge[i];
    if (a[0] * c[0] + a[1] * c[1] < 0.75) return e;
    const x = a[0] + c[0], y = a[1] + c[1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const d = depth / 2, rows = [];
  for (let k = 4; k >= 0; k--) {
    const t = (k / 4) * (Math.PI / 2);
    rows.push([bevel * (1 - Math.cos(t)), d - bevel + bevel * Math.sin(t), Math.cos(t), Math.sin(t)]);
  }
  for (let k = 1; k < 4; k++) rows.push([0, (d - bevel) * (1 - k / 2), 1, 0]);
  for (let k = 0; k <= 4; k++) {
    const t = (k / 4) * (Math.PI / 2);
    rows.push([bevel * (1 - Math.cos(t)), -(d - bevel) - bevel * Math.sin(t), Math.cos(t), -Math.sin(t)]);
  }
  for (let i = 0; i < len; i++) {
    const j = (i + 1) % len, ends = [[i, normalAt(i, edge[i])], [j, normalAt(j, edge[i])]];
    stitch(out, rows.map((r) => ends.map(([v, n]) => [loop[v][0] - miter[v][0] * r[0], loop[v][1] - miter[v][1] * r[0], r[1], n[0] * r[2], n[1] * r[2], r[3]])));
  }
  for (const s of [1, -1]) for (let i = 0; i < cap.length; i += 3) {
    const [a, b, c] = [cap[i], cap[i + 1], cap[i + 2]].map((v) => [loop[v][0] - miter[v][0] * bevel, loop[v][1] - miter[v][1] * bevel, s * d, 0, 0, s]);
    subTri(out, a, b, c);
  }
}

/* tube along a curve: radius (number or per-point list), elliptical section sx/sy, `twist` turns */
export function tube(out, points, radius, closed, sx, sy, twist) {
  const len = points.length, SEG = 28;
  const T = points.map((p, i) => norm(sub(points[closed ? (i + 1) % len : Math.min(i + 1, len - 1)], points[closed ? (i + len - 1) % len : Math.max(i - 1, 0)])));
  const off = (u, t) => {
    const k = dot(u, t);
    return norm([u[0] - t[0] * k, u[1] - t[1] * k, u[2] - t[2] * k]);
  };
  const U = [off(Math.abs(T[0][2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], T[0])];
  for (let i = 1; i < len; i++) U.push(off(U[i - 1], T[i]));
  let fix = 0;
  if (closed) {
    const end = off(U[len - 1], T[0]);
    fix = -Math.atan2(dot(end, cross(T[0], U[0])), dot(end, U[0]));
  }
  const rad = (i) => (typeof radius === "number" ? radius : radius[i]);
  const ring = (i, center, r, lean, along) => {
    const k = i % len, t = T[k], u = U[k], v = cross(t, u);
    /* the closing ring reuses the first frame, so only the whole twist applies there */
    const phi = closed && i === len ? twist * Math.PI * 2 : ((fix + twist * Math.PI * 2) * i) / (closed ? len : len - 1);
    const c = Math.cos(phi), s = Math.sin(phi);
    const A = [0, 1, 2].map((m) => u[m] * c + v[m] * s), B = [0, 1, 2].map((m) => v[m] * c - u[m] * s);
    const row = [];
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const p = [0, 1, 2].map((m) => center[m] + (A[m] * ca * sx + B[m] * sa * sy) * r);
      const n = norm([0, 1, 2].map((m) => ((A[m] * ca) / sx + (B[m] * sa) / sy) * lean + t[m] * along));
      row.push([p[0], p[1], p[2], n[0], n[1], n[2]]);
    }
    return row;
  };
  const rows = [];
  const cap = (i, sign, b) => {
    const r = rad(i) * Math.min(sx, sy), p = points[i].map((x, m) => x + T[i][m] * sign * r * Math.sin(b));
    return ring(i, p, rad(i) * Math.cos(b), Math.cos(b), sign * Math.sin(b));
  };
  if (!closed) for (let k = 6; k > 0; k--) rows.push(cap(0, -1, (k / 6) * (Math.PI / 2)));
  for (let i = 0; i < len + (closed ? 1 : 0); i++) rows.push(ring(i, points[i % len], rad(i % len), 1, 0));
  if (!closed) for (let k = 1; k <= 6; k++) rows.push(cap(len - 1, 1, (k / 6) * (Math.PI / 2)));
  stitch(out, rows);
}

/* ball pushed outwards: mode 0 soft blob, 1 spikes, 2 bumps */
export function blob(out, r, amp, freq, mode) {
  const seeds = [];
  const count = mode === 2 ? 48 : 30;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, q = Math.sqrt(1 - y * y), a = i * 2.39996;
    seeds.push([Math.cos(a) * q, y, Math.sin(a) * q]);
  }
  const shape = (d) => {
    if (!amp) return 0;
    if (mode === 0) return (Math.sin(d[0] * freq + 1.7) + Math.sin(d[1] * freq * 1.3 + 4.1) + Math.sin(d[2] * freq * 0.9 + 2.3) + Math.sin((d[0] + d[1] + d[2]) * freq * 0.7)) / 4;
    let s = 0;
    for (const k of seeds) s += Math.pow(Math.max(0, dot(d, k)), freq);
    return s;
  };
  const at = (d) => {
    const k = r * (1 + amp * shape(d));
    return [d[0] * k, d[1] * k, d[2] * k];
  };
  grid(out, amp ? 96 : 40, amp ? 128 : 64, (u, v) => {
    const b = u * Math.PI, a = v * Math.PI * 2;
    const d = [Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)];
    const p = at(d);
    let n = d;
    if (amp) {
      const t = norm(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), s = cross(d, t), e = 0.004;
      const p1 = at(norm([d[0] + t[0] * e, d[1] + t[1] * e, d[2] + t[2] * e]));
      const p2 = at(norm([d[0] + s[0] * e, d[1] + s[1] * e, d[2] + s[2] * e]));
      n = norm(cross(sub(p1, p), sub(p2, p)));
      if (dot(n, d) < 0) n = [-n[0], -n[1], -n[2]];
    }
    return [p[0], p[1], p[2], n[0], n[1], n[2]];
  });
}

/* several parts joined into one shape: [[spec, offset], ...] */
export function group(out, parts, build) {
  for (const [spec, o] of parts) {
    const part = [];
    build[spec[0]](part, ...spec.slice(1), build);
    for (let i = 0; i < part.length; i += 6) out.push(part[i] + o[0], part[i + 1] + o[1], part[i + 2] + o[2], part[i + 3], part[i + 4], part[i + 5]);
  }
}

/* builds a shape spec ([family, ...args]) and scales it to a common visual size */
/* Vertex layout: position, shading normal, and a smoothed normal. Displacing along the smoothed one keeps
   hard-edged shapes closed when a material wobbles, ripples or grows shells. */
export function buildShape(build, spec) {
  const out = [];
  build[spec[0]](out, ...spec.slice(1), build);
  let far = 0, side = 0;
  for (let i = 0; i < out.length; i += 6) {
    far = Math.max(far, Math.hypot(out[i], out[i + 1], out[i + 2]));
    side = Math.max(side, Math.abs(out[i]), Math.abs(out[i + 1]), Math.abs(out[i + 2]));
  }
  const k = 0.58 / Math.sqrt(far * side || 1);
  const data = new Float32Array((out.length / 6) * 9);
  const sums = new Map(), at = [];
  for (let i = 0; i < out.length; i += 6) {
    const key = `${Math.round(out[i] * 2000)},${Math.round(out[i + 1] * 2000)},${Math.round(out[i + 2] * 2000)}`;
    let sum = sums.get(key);
    if (!sum) sums.set(key, (sum = [0, 0, 0]));
    for (let m = 0; m < 3; m++) sum[m] += out[i + 3 + m];
    at.push(sum);
  }
  at.forEach((sum, v) => {
    const i = v * 6, j = v * 9, len = Math.hypot(sum[0], sum[1], sum[2]);
    for (let m = 0; m < 3; m++) {
      data[j + m] = out[i + m] * k;
      data[j + 3 + m] = out[i + 3 + m];
      data[j + 6 + m] = len > 1e-4 ? sum[m] / len : out[i + 3 + m];
    }
  });
  return data;
}
