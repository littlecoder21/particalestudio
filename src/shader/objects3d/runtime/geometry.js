import { clamp, cross, dot, norm, sub } from "./math.js";

/* Every family appends triangles to `out` as x,y,z,nx,ny,nz per vertex. Winding is fixed from the normals. */
export function tri(out, a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
  if (fx * fx + fy * fy + fz * fz < 1e-20) return;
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
export function tube(out, points, radius, closed, sx, sy, twist, seg) {
  const len = points.length, SEG = typeof seg === "number" ? seg : 28;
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
export function blob(out, r, amp, freq, mode, spikes, seed, res) {
  const seeds = [];
  const count = typeof spikes === "number" ? spikes : mode === 2 ? 48 : 30;
  const turn = typeof seed === "number" ? seed : 0, dense = typeof res === "number" ? res : 1;
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count, q = Math.sqrt(1 - y * y), a = i * 2.39996 + turn;
    seeds.push([Math.cos(a) * q, y, Math.sin(a) * q]);
  }
  const shape = (d) => {
    if (!amp) return 0;
    if (mode === 0) return (Math.sin(d[0] * freq + 1.7 + turn) + Math.sin(d[1] * freq * 1.3 + 4.1 + turn * 2.1) + Math.sin(d[2] * freq * 0.9 + 2.3 + turn * 3.3) + Math.sin((d[0] + d[1] + d[2]) * freq * 0.7 + turn * 1.4)) / 4;
    let s = 0;
    for (const k of seeds) s += Math.pow(Math.max(0, dot(d, k)), freq);
    return s;
  };
  const at = (d) => {
    const k = r * (1 + amp * shape(d));
    return [d[0] * k, d[1] * k, d[2] * k];
  };
  grid(out, Math.round((amp ? 96 : 40) * dense), Math.round((amp ? 128 : 64) * dense), (u, v) => {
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

/* ── parametric families: what an edited shape is built from ── */

/* split a triangle until no edge is longer than h. A shared edge is always halved the same way, so no cracks open */
export function splitTri(out, a, b, c, h) {
  const ab = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const bc = Math.hypot(b[0] - c[0], b[1] - c[1], b[2] - c[2]);
  const ca = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const far = Math.max(ab, bc, ca);
  if (far <= h * 1.000001) return tri(out, a, b, c);
  const mid = (p, q) => p.map((x, i) => (x + q[i]) / 2);
  if (far === ab) {
    const m = mid(a, b);
    splitTri(out, a, m, c, h);
    splitTri(out, m, b, c, h);
  } else if (far === bc) {
    const m = mid(b, c);
    splitTri(out, a, b, m, h);
    splitTri(out, a, m, c, h);
  } else {
    const m = mid(c, a);
    splitTri(out, a, b, m, h);
    splitTri(out, m, b, c, h);
  }
}

/* the number of parts splitTri cuts an edge of this length into */
export function pieces(length, h) {
  let n = 1;
  while (length / n > h * 1.000001) n *= 2;
  return n;
}

/* a counter-clockwise outline moved inwards by d. Edges that would turn inside out close up into a point */
export function insetLoop(loop, d) {
  const len = loop.length, { edge, miter } = miters(loop);
  const q = loop.map((p, i) => [p[0] - miter[i][0] * d, p[1] - miter[i][1] * d]);
  if (!d) return q;
  const gone = loop.map(() => false);
  for (let pass = 0; pass < len; pass++) {
    let found = false;
    for (let i = 0; i < len; i++) {
      const j = (i + 1) % len;
      if (!gone[i] && (q[j][0] - q[i][0]) * (loop[j][0] - loop[i][0]) + (q[j][1] - q[i][1]) * (loop[j][1] - loop[i][1]) < -1e-12) gone[i] = found = true;
    }
    if (!found || gone.every(Boolean)) break;
    for (let i = 0; i < len; i++) {
      if (gone[i] || !gone[(i + 1) % len]) continue;
      let j = (i + 1) % len;
      while (gone[j]) j = (j + 1) % len;
      /* where the moved lines before and after the closed run cross */
      const a = loop[i], b = loop[(i + 1) % len], c = loop[j], e = loop[(j + 1) % len];
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = e[0] - c[0], vy = e[1] - c[1];
      const px = a[0] - edge[i][0] * d, py = a[1] - edge[i][1] * d;
      const det = ux * vy - uy * vx;
      const t = Math.abs(det) < 1e-9 ? NaN : ((c[0] - edge[j][0] * d - px) * vy - (c[1] - edge[j][1] * d - py) * vx) / det;
      const from = q[(i + 1) % len], to = q[j];
      let point = [px + ux * t, py + uy * t];
      if (!(Math.hypot(point[0] - from[0], point[1] - from[1]) < d * 4)) point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      for (let v = (i + 1) % len; ; v = (v + 1) % len) {
        q[v] = point;
        if (v === j) break;
      }
    }
  }
  return uncross(q);
}

/* closes the small loops an inset leaves at sharp tips: points between two crossing edges move to the crossing */
export function uncross(q) {
  const len = q.length, reach = Math.min(16, len >> 1);
  for (let pass = 0; pass < 4; pass++) {
    let found = false;
    for (let i = 0; i < len; i++) {
      for (let k = reach; k >= 2; k--) {
        const j = (i + k) % len;
        const a = q[i], b = q[(i + 1) % len], c = q[j], e = q[(j + 1) % len];
        const ux = b[0] - a[0], uy = b[1] - a[1], vx = e[0] - c[0], vy = e[1] - c[1], det = ux * vy - uy * vx;
        if (Math.abs(det) < 1e-12) continue;
        const t = ((c[0] - a[0]) * vy - (c[1] - a[1]) * vx) / det, s = ((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) / det;
        if (t <= 1e-6 || t >= 1 - 1e-6 || s <= 1e-6 || s >= 1 - 1e-6) continue;
        const point = [a[0] + ux * t, a[1] + uy * t];
        for (let n = 1; n <= k; n++) q[(i + n) % len] = point;
        found = true;
        break;
      }
    }
    if (!found) break;
  }
  return q;
}

/* a bevelled edge at u (0 side wall, 1 face): [inset, rise, normal out, normal up]. style 0 round, 1 flat, 2 cove */
export function bevelAt(style, u) {
  const a = (u * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
  if (style === 1) return [u, u, Math.SQRT1_2, Math.SQRT1_2];
  if (style === 2) return [s, 1 - c, s, c];
  return [1 - c, s, c, s];
}

/* an outline pushed into a solid along Z. `cap` holds triangle indices of the innermost outline */
export function prism(out, loop, depth, bevel, cap, steps, style, h) {
  const len = loop.length, { edge } = miters(loop), d = depth / 2;
  const normalAt = (i, e) => {
    const a = edge[(i + len - 1) % len], c = edge[i];
    if (a[0] * c[0] + a[1] * c[1] < 0.75) return e;
    const x = a[0] + c[0], y = a[1] + c[1], l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  const face = insetLoop(loop, bevel);
  /* sides are cut as finely as the caps cut the same edge, so they meet exactly */
  const cuts = face.map((p, i) => pieces(Math.hypot(face[(i + 1) % len][0] - p[0], face[(i + 1) % len][1] - p[1]), h));
  /* bands of rows: [inset, z, normal out, normal z] */
  const bands = [], side = d - bevel;
  if (bevel > 0) for (const s of [1, -1]) {
    const band = [];
    for (let k = 0; k <= steps; k++) {
      const [i, rise, nr, nz] = bevelAt(style, k / steps);
      band.push([bevel * i, s * (side + bevel * rise), nr, s * nz]);
    }
    bands.push(band);
  }
  if (side > 1e-6) {
    const n = Math.max(1, Math.ceil((2 * side) / h)), band = [];
    for (let k = 0; k <= n; k++) band.push([0, side - (2 * side * k) / n, 1, 0]);
    bands.push(band);
  }
  for (const band of bands) {
    const rings = band.map((r) => insetLoop(loop, r[0]));
    for (let i = 0; i < len; i++) {
      const j = (i + 1) % len, na = normalAt(i, edge[i]), nb = normalAt(j, edge[i]), n = cuts[i];
      stitch(out, band.map((r, at) => {
        const a = rings[at][i], b = rings[at][j], row = [];
        for (let k = 0; k <= n; k++) {
          const t = k / n, x = na[0] + (nb[0] - na[0]) * t, y = na[1] + (nb[1] - na[1]) * t, l = Math.hypot(x, y) || 1;
          row.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r[1], (x / l) * r[2], (y / l) * r[2], r[3]]);
        }
        return row;
      }));
    }
  }
  for (const s of [1, -1]) for (let i = 0; i < cap.length; i += 3) {
    const [a, b, c] = [cap[i], cap[i + 1], cap[i + 2]].map((v) => [face[v][0], face[v][1], s * d, 0, 0, s]);
    splitTri(out, a, b, c, h);
  }
}

/* the closed cross-section of a turned profile, without repeated points */
export function sectionOf(strips) {
  const list = [];
  for (const strip of strips) for (const p of strip) {
    const last = list[list.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 1e-6) list.push([p[0], p[1]]);
  }
  const first = list[0], last = list[list.length - 1];
  if (list.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) list.pop();
  return list;
}

/* a profile turned around Y. strips: smooth runs of [radius, height, normal r, normal y]; a partial turn is capped */
export function revolve(out, strips, segments, from, sweep, cap) {
  for (const strip of strips) {
    stitch(out, strip.map(([r, y, nr, ny]) => {
      const row = [];
      for (let j = 0; j <= segments; j++) {
        const a = from + (sweep * j) / segments, c = Math.cos(a), s = Math.sin(a);
        row.push([r * c, y, r * s, nr * c, ny, nr * s]);
      }
      return row;
    }));
  }
  if (!cap.length) return;
  const section = sectionOf(strips);
  for (const [a, side] of [[from, -1], [from + sweep, 1]]) {
    const c = Math.cos(a), s = Math.sin(a), nx = -s * side, nz = c * side;
    for (let i = 0; i < cap.length; i += 3) {
      const [p, q, r] = [cap[i], cap[i + 1], cap[i + 2]].map((v) => [section[v][0] * c, section[v][1], section[v][0] * s, nx, 0, nz]);
      tri(out, p, q, r);
    }
  }
}

/* a convex solid with rounded (steps > 1) or chamfered (steps 1) edges: a slightly shrunk copy, grown by `bevel` */
export function rpoly(out, verts, faces, bevel, steps, h) {
  const normals = faces.map((f) => {
    const n = norm(cross(sub(verts[f[1]], verts[f[0]]), sub(verts[f[2]], verts[f[0]])));
    return dot(n, verts[f[0]]) < 0 ? [-n[0], -n[1], -n[2]] : n;
  });
  const inner = Math.min(...faces.map((f, i) => dot(normals[i], verts[f[0]])));
  const small = 1 - bevel / inner;
  const v = verts.map((p) => [p[0] * small, p[1] * small, p[2] * small]);
  /* a point `bevel` away from vertex i towards n, shaded with m */
  const at = (i, n, m = n) => [v[i][0] + n[0] * bevel, v[i][1] + n[1] * bevel, v[i][2] + n[2] * bevel, m[0], m[1], m[2]];
  const between = (a, b, t) => {
    const angle = Math.acos(clamp(dot(a, b), -1, 1));
    if (angle < 1e-5) return a;
    const s = Math.sin((1 - t) * angle), e = Math.sin(t * angle);
    return norm([a[0] * s + b[0] * e, a[1] * s + b[1] * e, a[2] * s + b[2] * e]);
  };
  faces.forEach((f, k) => {
    for (let i = 1; i < f.length - 1; i++) splitTri(out, at(f[0], normals[k]), at(f[i], normals[k]), at(f[i + 1], normals[k]), h);
  });
  if (!bevel) return;
  const edges = new Map();
  faces.forEach((f, k) => f.forEach((a, i) => {
    const b = f[(i + 1) % f.length], key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key).push(k);
  }));
  for (const [key, [i, j]] of edges) {
    const [a, b] = key.split("-").map(Number), ni = normals[i], nj = normals[j], flat = between(ni, nj, 0.5);
    const n = pieces(Math.hypot(v[b][0] - v[a][0], v[b][1] - v[a][1], v[b][2] - v[a][2]), h), rows = [];
    for (let s = 0; s <= steps; s++) {
      const to = between(ni, nj, s / steps), p = at(a, to, steps > 1 ? to : flat), q = at(b, to, steps > 1 ? to : flat);
      const row = [];
      for (let k = 0; k <= n; k++) row.push(p.map((x, m) => x + ((q[m] - x) * k) / n));
      rows.push(row);
    }
    stitch(out, rows);
  }
  /* corners: walk the faces around each vertex */
  verts.forEach((_, i) => {
    const around = faces.map((f, k) => [f, k]).filter(([f]) => f.includes(i));
    const order = [around[0]];
    while (order.length < around.length) {
      const [f] = order[order.length - 1], next = f[(f.indexOf(i) + 1) % f.length];
      const found = around.find((o) => !order.includes(o) && o[0].includes(next)) || around.find((o) => !order.includes(o));
      order.push(found);
    }
    const sum = order.reduce((t, [, k]) => [t[0] + normals[k][0], t[1] + normals[k][1], t[2] + normals[k][2]], [0, 0, 0]);
    const middle = norm(sum), rim = [];
    order.forEach(([, k], n) => {
      const other = order[(n + 1) % order.length][1];
      for (let s = 0; s < steps; s++) rim.push(between(normals[k], normals[other], s / steps));
    });
    rim.push(rim[0]);
    if (steps === 1) {
      const points = rim.map((n) => at(i, n, middle));
      const centre = points[0].map((_, m) => points.slice(1).reduce((t, p) => t + p[m], 0) / (points.length - 1));
      for (let k = 1; k < points.length; k++) tri(out, centre, points[k - 1], points[k]);
      return;
    }
    const rows = [];
    for (let m = 0; m <= steps; m++) rows.push(rim.map((n) => at(i, between(n, middle, m / steps))));
    stitch(out, rows);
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

/* runs the family a spec names; returns x,y,z,nx,ny,nz per vertex */
export function rawShape(build, spec) {
  const out = [];
  build[spec[0]](out, ...spec.slice(1), build);
  return out;
}

/* the scale that gives a mesh the common visual size */
export function fitScale(out) {
  let far = 0, side = 0;
  for (let i = 0; i < out.length; i += 6) {
    far = Math.max(far, Math.hypot(out[i], out[i + 1], out[i + 2]));
    side = Math.max(side, Math.abs(out[i]), Math.abs(out[i + 1]), Math.abs(out[i + 2]));
  }
  return 0.58 / Math.sqrt(far * side || 1);
}

/* stretches an edited shape */
export function reshape(out, sx, sy, sz) {
  for (let i = 0; i < out.length; i += 6) {
    out[i] *= sx;
    out[i + 1] *= sy;
    out[i + 2] *= sz;
    const nx = out[i + 3] / sx, ny = out[i + 4] / sy, nz = out[i + 5] / sz, l = Math.hypot(nx, ny, nz) || 1;
    out[i + 3] = nx / l;
    out[i + 4] = ny / l;
    out[i + 5] = nz / l;
  }
}

/* gives every triangle one flat normal */
export function facet(out) {
  for (let i = 0; i < out.length; i += 18) {
    const p = [out[i], out[i + 1], out[i + 2]];
    let n = norm(cross(sub([out[i + 6], out[i + 7], out[i + 8]], p), sub([out[i + 12], out[i + 13], out[i + 14]], p)));
    if (dot(n, [out[i + 3] + out[i + 9] + out[i + 15], out[i + 4] + out[i + 10] + out[i + 16], out[i + 5] + out[i + 11] + out[i + 17]]) < 0) n = [-n[0], -n[1], -n[2]];
    for (let v = 0; v < 3; v++) for (let m = 0; m < 3; m++) out[i + v * 6 + 3 + m] = n[m];
  }
}

/* builds a shape spec ([family, ...args]) and scales it to a common visual size.
   ["fit", spec, scale, sx, sy, sz, flat, modifiers] is an edited shape: it keeps its preset's scale, so
   dimensions show. Modifiers are [name, ...args] run in order. */
/* Vertex layout: position, shading normal, and a smoothed normal. Displacing along the smoothed one keeps
   hard-edged shapes closed when a material wobbles, ripples or grows shells. */
export function buildShape(build, spec) {
  const edited = spec[0] === "fit";
  const out = rawShape(build, edited ? spec[1] : spec);
  let k;
  if (edited) {
    reshape(out, spec[3], spec[4], spec[5]);
    for (const [name, ...args] of spec[7] || []) build[name](out, ...args);
    if (spec[6]) facet(out);
    let far = 0;
    for (let i = 0; i < out.length; i += 6) far = Math.max(far, Math.hypot(out[i], out[i + 1], out[i + 2]));
    /* never larger than the space the stage draws an object in */
    k = Math.min(spec[2], 1.1 / (far || 1));
  } else k = fitScale(out);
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
