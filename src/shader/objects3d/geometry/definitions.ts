/**
 * What each of the 50 shapes exposes, and how its values become a ShapeSpec. Defaults describe the preset, so an
 * edited shape starts from exactly what you see and only changes where you move a control.
 */
import { insetLoop, sectionOf } from "../runtime/geometry.js";
import type { ShapeSpec } from "../runtime/types";
import { catmull, cloud, moon, regular, ringAt, triangulate } from "../shapes";
import { count, range, select, toggle, type Parameter, type ParamValues } from "../params";

type P2 = [number, number];
type P3 = [number, number, number];
/** [radius, height, normal out, normal up] */
type Turn = [number, number, number, number];

export interface Built {
  shape: ShapeSpec;
  stretch: P3;
  flat: boolean;
}

export interface GeometryDefinition {
  parameters: Parameter[];
  build: (v: ParamValues) => Built;
}

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const r3 = (x: number): number => Math.round(x * 1000) / 1000;
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const seq = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const num = (v: ParamValues, id: string): number => v[id] as number;

/* ───────── shared controls ───────── */

const stretch = (id: "sx" | "sy" | "sz", label: string): Parameter => range("Dimensions", id, label, 1, 0.25, 2, 0.01, { unit: "×" });
const STRETCH = [stretch("sx", "Width"), stretch("sy", "Height"), stretch("sz", "Depth")];
const SIDES = [stretch("sx", "Width stretch"), stretch("sz", "Depth stretch")];
const flatShading = (when?: (v: ParamValues) => boolean): Parameter => toggle("Detail", "flat", "Flat shading", false, when ? { when } : {});

function define(parameters: Parameter[], shape: (v: ParamValues) => ShapeSpec): GeometryDefinition {
  return {
    parameters,
    build: (v) => ({
      shape: shape(v),
      stretch: [(v.sx as number) ?? 1, (v.sy as number) ?? 1, (v.sz as number) ?? 1],
      flat: v.flat === true,
    }),
  };
}

/* ───────── turned shapes ───────── */

/** A straight run of a profile, cut into pieces no longer than `step`. */
function line(a: P2, b: P2, normal: P2, parts?: number): Turn[] {
  const n = parts ?? Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.05));
  return seq(n + 1).map((i): Turn => [r4(a[0] + ((b[0] - a[0]) * i) / n), r4(a[1] + ((b[1] - a[1]) * i) / n), r4(normal[0]), r4(normal[1])]);
}

const bend = (cx: number, cy: number, radius: number, from: number, to: number, n: number): Turn[] =>
  seq(n + 1).map((i): Turn => {
    const a = from + ((to - from) * i) / n;
    return [r4(cx + Math.cos(a) * radius), r4(cy + Math.sin(a) * radius), r4(Math.cos(a)), r4(Math.sin(a))];
  });

/** Joins runs that meet smoothly. */
const join = (...runs: Turn[][]): Turn[] => runs.flatMap((run, i) => (i ? run.slice(1) : run));

/** A polyline profile with the same smoothing rule as the lathe family: corners sharper than ~53° stay sharp. */
export function profileStrips(points: number[][]): Turn[][] {
  const segs: { a: P2; b: P2; n: P2 }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as P2, b = points[i] as P2, l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > 1e-6) segs.push({ a, b, n: [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] });
  }
  const smooth = (p: P2, q: P2 | undefined): P2 => {
    if (!q || p[0] * q[0] + p[1] * q[1] < 0.6) return p;
    const x = p[0] + q[0], y = p[1] + q[1], l = Math.hypot(x, y);
    return [x / l, y / l];
  };
  const strips: Turn[][] = [];
  segs.forEach((s, i) => {
    const before = segs[i - 1];
    const n0 = smooth(s.n, before?.n), n1 = smooth(s.n, segs[i + 1]?.n);
    const run = line(s.a, s.b, [0, 0]).map((p, k, all): Turn => {
      const u = k / (all.length - 1);
      const x = n0[0] + (n1[0] - n0[0]) * u, y = n0[1] + (n1[1] - n0[1]) * u, l = Math.hypot(x, y) || 1;
      return [p[0], p[1], r4(x / l), r4(y / l)];
    });
    if (before && before.n[0] * s.n[0] + before.n[1] * s.n[1] >= 0.6) strips[strips.length - 1]!.push(...run.slice(1));
    else strips.push(run);
  });
  return strips;
}

const sweepParams = (): Parameter[] => [
  range("Shape", "arc", "Sweep", 360, 30, 360, 1, { unit: "°" }),
  range("Shape", "arcStart", "Sweep start", 0, 0, 360, 1, { unit: "°", when: (v) => num(v, "arc") < 360 }),
];

function turnSpec(strips: Turn[][], segments: number, v: ParamValues): ShapeSpec {
  const whole = num(v, "arc") >= 360;
  return ["revolve", strips, segments, whole ? 0 : r4(num(v, "arcStart") * DEG), r4(num(v, "arc") * DEG), whole ? [] : triangulate(sectionOf(strips))];
}

function sphere(): GeometryDefinition {
  return define([
    range("Dimensions", "radius", "Radius", 0.55, 0.2, 0.9),
    ...STRETCH,
    ...sweepParams(),
    range("Shape", "thetaStart", "Cut from top", 0, 0, 170, 1, { unit: "°" }),
    range("Shape", "thetaLength", "Polar length", 180, 10, 180, 1, { unit: "°", limit: (v) => 180 - num(v, "thetaStart") }),
    count("Detail", "widthSegments", "Width segments", 64, 3, 128),
    count("Detail", "heightSegments", "Height segments", 40, 2, 96),
    flatShading(),
  ], (v) => {
    const R = num(v, "radius"), top = num(v, "thetaStart") * DEG, bottom = top + num(v, "thetaLength") * DEG;
    const n = num(v, "heightSegments");
    const strips: Turn[][] = [];
    /* a cut sphere is closed with flat faces, so glass and water still have an inside */
    if (bottom < Math.PI - 1e-3) strips.push(line([0, R * Math.cos(bottom)], [R * Math.sin(bottom), R * Math.cos(bottom)], [0, -1]));
    strips.push(seq(n + 1).map((i): Turn => {
      const t = bottom - ((bottom - top) * i) / n;
      return [r4(R * Math.sin(t)), r4(R * Math.cos(t)), r4(Math.sin(t)), r4(Math.cos(t))];
    }));
    if (top > 1e-3) strips.push(line([R * Math.sin(top), R * Math.cos(top)], [0, R * Math.cos(top)], [0, 1]));
    return turnSpec(strips, num(v, "widthSegments"), v);
  });
}

function capsule(): GeometryDefinition {
  return define([
    range("Dimensions", "radius", "Radius", 0.3, 0.08, 0.5),
    range("Dimensions", "length", "Straight length", 0.6, 0, 1.4),
    ...SIDES,
    ...sweepParams(),
    count("Detail", "radialSegments", "Radial segments", 48, 3, 128),
    count("Detail", "capSegments", "Cap segments", 8, 1, 32),
    count("Detail", "heightSegments", "Height segments", 12, 1, 64),
    flatShading(),
  ], (v) => {
    const r = num(v, "radius"), h = num(v, "length") / 2, k = num(v, "capSegments");
    const lower = bend(0, -h, r, -Math.PI / 2, 0, k), upper = bend(0, h, r, 0, Math.PI / 2, k);
    const strip = h > 0.001 ? join(lower, line([r, -h], [r, h], [1, 0], num(v, "heightSegments")), upper) : join(lower, upper);
    return turnSpec([strip], num(v, "radialSegments"), v);
  });
}

interface Round {
  top: number;
  bottom: number;
  height: number;
  bevel: number;
  /** keeps a preset that is not centred (the cone) where it was */
  lift?: number;
}

/** angle of the side wall, measured from the bottom face */
const lean = (v: ParamValues): number => Math.atan2(num(v, "height"), num(v, "radiusTop") - num(v, "radiusBottom"));
const hollow = (v: ParamValues): boolean => v.open === true && Math.min(num(v, "radiusTop"), num(v, "radiusBottom")) >= 0.06;

/** Cylinder, cone and disc: one tapered solid with rounded rims, or a tube with walls when open. */
function cylinder(d: Round): GeometryDefinition {
  const lift = d.lift ?? 0;
  return define([
    range("Dimensions", "radiusTop", "Top radius", d.top, 0, 0.8, 0.002),
    range("Dimensions", "radiusBottom", "Bottom radius", d.bottom, 0.05, 0.8),
    range("Dimensions", "height", "Height", d.height, 0.06, 1.8),
    ...SIDES,
    toggle("Shape", "open", "Open ended", false, { when: (v) => Math.min(num(v, "radiusTop"), num(v, "radiusBottom")) >= 0.06 }),
    range("Shape", "wall", "Wall thickness", 0.06, 0.02, 0.3, 0.005, { when: hollow, limit: (v) => Math.min(num(v, "radiusTop"), num(v, "radiusBottom")) - 0.01 }),
    ...sweepParams(),
    range("Bevel", "bevel", "Bevel", d.bevel, 0, 0.4, 0.005, {
      when: (v) => !hollow(v),
      limit: (v) => {
        const a = lean(v), t = Math.tan(a / 2), side = Math.hypot(num(v, "height"), num(v, "radiusTop") - num(v, "radiusBottom"));
        return 0.98 * Math.min(num(v, "height") / 2, num(v, "radiusBottom") / t, side / t);
      },
    }),
    count("Bevel", "bevelSegments", "Bevel segments", 3, 1, 12, { when: (v) => !hollow(v) && num(v, "bevel") > 0 }),
    count("Detail", "radialSegments", "Radial segments", 72, 3, 128),
    count("Detail", "heightSegments", "Height segments", 20, 1, 64),
    flatShading(),
  ], (v) => {
    const rt = num(v, "radiusTop"), rb = num(v, "radiusBottom"), y = num(v, "height") / 2;
    const a = lean(v), L = Math.hypot(2 * y, rt - rb), dir: P2 = [(rt - rb) / L, (2 * y) / L], out: P2 = [dir[1], -dir[0]];
    const rows = num(v, "heightSegments"), low = lift - y, high = lift + y;
    let strips: Turn[][];
    if (hollow(v)) {
      const w = num(v, "wall");
      strips = [
        line([rb, low], [rt, high], out, rows),
        line([rt, high], [rt - w, high], [0, 1]),
        line([rt - w, high], [rb - w, low], [-out[0], -out[1]], rows),
        line([rb - w, low], [rb, low], [0, -1]),
      ];
    } else {
      const wanted = num(v, "bevel") >= 0.004 ? num(v, "bevel") : 0;
      const tb = Math.tan(a / 2), tt = Math.tan((Math.PI - a) / 2);
      const b1 = wanted, t1 = b1 * tb;
      /* a narrow top takes a smaller bevel, down to a sharp tip */
      const b2 = Math.max(0, Math.min(wanted, rt / tt, (L - t1) / tt)), t2 = b2 * tt;
      const cap = line([0, low], [rb - t1, low], [0, -1]);
      const side = line([rb + dir[0] * t1, low + dir[1] * t1], [rt - dir[0] * t2, high - dir[1] * t2], out, rows);
      const lid = line([rt - t2, high], [0, high], [0, 1]);
      const segments = num(v, "bevelSegments");
      const corner = (cx: number, cy: number, r: number, from: number, to: number): Turn[] => {
        if (segments > 1) return bend(cx, cy, r, from, to, segments);
        /* one segment is a flat chamfer */
        const mid = (from + to) / 2;
        return bend(cx, cy, r, from, to, 1).map((p): Turn => [p[0], p[1], r4(Math.cos(mid)), r4(Math.sin(mid))]);
      };
      const lower = b1 ? corner(rb - t1, low + b1, b1, -Math.PI / 2, a - Math.PI / 2) : null;
      const upper = b2 > 1e-4 ? corner(rt - t2, high - b2, b2, a - Math.PI / 2, Math.PI / 2) : null;
      strips = [cap];
      const add = (run: Turn[], smooth: boolean) => {
        if (smooth) strips[strips.length - 1] = join(strips[strips.length - 1]!, run);
        else strips.push(run);
      };
      if (lower) add(lower, segments > 1);
      add(side, !!lower && segments > 1);
      if (upper) add(upper, segments > 1);
      if (rt - t2 > 1e-4) add(lid, !!upper && segments > 1);
    }
    return turnSpec(strips, num(v, "radialSegments"), v);
  });
}

const spline = (controls: number[][], samples: number): number[][] =>
  catmull(controls, false, samples).map(([r, y]) => [r3(Math.max(0, r!)), r3(y!)]);

function turned(extra: Parameter[], profile: (v: ParamValues) => number[][], curved = false): GeometryDefinition {
  return define([
    ...STRETCH,
    ...extra,
    ...sweepParams(),
    count("Detail", "radialSegments", "Radial segments", 72, 3, 128),
    ...(curved ? [count("Detail", "samples", "Curve samples", 6, 1, 12)] : []),
    flatShading(),
  ], (v) => turnSpec(profileStrips(profile(v)), num(v, "radialSegments"), v));
}

const drop = turned([range("Shape", "tip", "Tip height", 0.64, 0.3, 1.2)], (v) => {
  const tip = num(v, "tip");
  return [...seq(21).map((i) => {
    const a = -Math.PI / 2 + (i / 20) * (TAU / 3);
    return [r3(Math.cos(a) * 0.4), r3(Math.sin(a) * 0.4 - 0.16)];
  }), [0.012, r3(tip - 0.01)], [0, tip]];
});

const hourglass = turned([range("Shape", "waist", "Waist", 0.07, 0.02, 0.3, 0.005)], (v) => {
  const w = num(v, "waist"), k = (r: number): number => r3(w + (r - 0.07) * ((0.39 - w) / 0.32));
  return [[0, -0.6], [0.34, -0.6], [0.39, -0.57], [0.39, -0.52], [0.34, -0.49], [k(0.24), -0.33], [k(0.1), -0.1], [w, 0], [k(0.1), 0.1], [k(0.24), 0.33], [0.34, 0.49], [0.39, 0.52], [0.39, 0.57], [0.34, 0.6], [0, 0.6]];
});

const vase = turned([
  range("Shape", "belly", "Belly", 0.4, 0.24, 0.65),
  range("Shape", "neck", "Neck", 0.13, 0.11, 0.34),
  range("Shape", "lip", "Lip", 0.26, 0.14, 0.45),
], (v) => {
  const belly = num(v, "belly"), neck = num(v, "neck"), lip = num(v, "lip");
  return spline([[0, -0.6], [0.25, -0.6], [belly - 0.01, -0.36], [belly, -0.08], [neck + 0.1, 0.2], [neck, 0.38], [(neck + lip) / 2 - 0.025, 0.52], [lip, 0.6], [lip - 0.06, 0.62], [Math.min(neck, lip) - 0.04, 0.46], [0, 0.44]], num(v, "samples"));
}, true);

const bell = turned([range("Shape", "flare", "Flare", 0.55, 0.36, 0.8)], (v) => {
  const f = num(v, "flare");
  return spline([[0, -0.3], [0.3, -0.34], [f - 0.05, -0.48], [f, -0.42], [0.39, -0.28], [0.31, 0.06], [0.27, 0.28], [0.15, 0.42], [0, 0.46]], num(v, "samples"));
}, true);

const saucer = turned([range("Shape", "crown", "Dome height", 0.32, 0.14, 0.7)], (v) => {
  const k = (y: number): number => r3(0.09 + ((y - 0.09) * (num(v, "crown") - 0.09)) / 0.23);
  return spline([[0, -0.2], [0.24, -0.17], [0.58, -0.04], [0.62, 0.01], [0.52, 0.06], [0.27, 0.09], [0.22, k(0.22)], [0.12, k(0.3)], [0, k(0.32)]], num(v, "samples"));
}, true);

const lens = turned([], (v) => spline([[0, -0.2], [0.26, -0.17], [0.47, -0.09], [0.57, 0], [0.47, 0.09], [0.26, 0.17], [0, 0.2]], num(v, "samples")), true);

const dome = turned([], () => [[0, -0.22], [0.51, -0.22], ...seq(17).map((i) => [r3(Math.cos((i / 16) * (Math.PI / 2)) * 0.55), r3(-0.19 + Math.sin((i / 16) * (Math.PI / 2)) * 0.52)])]);

/* ───────── polyhedra ───────── */

const POLY_DETAIL = [0.15, 0.09, 0.06, 0.04];
type Face = [number, number, number];

const minus = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function normalOf(points: P3[], [a, b, c]: Face): P3 {
  const u = minus(points[b]!, points[a]!), w = minus(points[c]!, points[a]!);
  const n: P3 = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const l = Math.hypot(...n) || 1;
  return [n[0] / l, n[1] / l, n[2] / l];
}

/**
 * The faces of a convex hull, built one point at a time so the surface is always closed (random stones have
 * nearly flat neighbours that a distance test mixes up). Triangles lying in one plane are joined into a polygon.
 */
export function convexFaces(points: P3[]): number[][] {
  const n = points.length;
  const far = (score: (p: P3) => number): number => points.reduce((best, p, i) => (score(p) > score(points[best]!) ? i : best), 0);
  const a = far((p) => p[0]), b = far((p) => Math.hypot(...minus(p, points[a]!)));
  const c = far((p) => {
    const u = minus(points[b]!, points[a]!), w = minus(p, points[a]!);
    return Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
  });
  const base = normalOf(points, [a, b, c]);
  const d = far((p) => Math.abs(dot3(base, minus(p, points[a]!))));
  const inside = [0, 1, 2].map((m) => (points[a]![m]! + points[b]![m]! + points[c]![m]! + points[d]![m]!) / 4) as P3;
  const facing = (f: Face): Face => (dot3(normalOf(points, f), minus(points[f[0]]!, inside)) < 0 ? [f[0], f[2], f[1]] : f);
  let faces: Face[] = ([[a, b, c], [a, b, d], [a, c, d], [b, c, d]] as Face[]).map(facing);
  for (let i = 0; i < n; i++) {
    const seen = faces.filter((f) => dot3(normalOf(points, f), minus(points[i]!, points[f[0]]!)) > 1e-7);
    if (!seen.length) continue;
    const edges = new Set(seen.flatMap((f) => [`${f[0]},${f[1]}`, `${f[1]},${f[2]}`, `${f[2]},${f[0]}`]));
    /* the rim of what the new point sees: edges whose other side stays */
    const rim = [...edges].map((e) => e.split(",").map(Number)).filter(([from, to]) => !edges.has(`${to},${from}`));
    faces = [...faces.filter((f) => !seen.includes(f)), ...rim.map(([from, to]): Face => [from!, to!, i])];
  }

  const beside = new Map<string, number>();
  faces.forEach((f, k) => f.forEach((from, e) => beside.set(`${from},${f[(e + 1) % 3]}`, k)));
  const taken = new Set<number>();
  return faces.flatMap((seed, k) => {
    if (taken.has(k)) return [];
    const normal = normalOf(points, seed), origin = points[seed[0]]!;
    const group = [k];
    taken.add(k);
    for (let g = 0; g < group.length; g++) {
      const f = faces[group[g]!]!;
      f.forEach((from, e) => {
        const next = beside.get(`${f[(e + 1) % 3]},${from}`);
        if (next === undefined || taken.has(next)) return;
        if (!faces[next]!.every((v) => Math.abs(dot3(normal, minus(points[v]!, origin))) < 6e-4)) return;
        taken.add(next);
        group.push(next);
      });
    }
    const after = new Map<number, number>();
    for (const g of group) {
      const f = faces[g]!;
      f.forEach((from, e) => {
        const to = f[(e + 1) % 3]!, other = beside.get(`${to},${from}`);
        if (other === undefined || !group.includes(other)) after.set(from, to);
      });
    }
    const loop = [after.keys().next().value!];
    while (loop.length < after.size) loop.push(after.get(loop[loop.length - 1]!)!);
    return [loop];
  });
}

const hulls = new Map<string, { verts: P3[]; faces: number[][]; inner: number }>();

function solidOf(points: P3[]) {
  const key = JSON.stringify(points);
  let found = hulls.get(key);
  if (!found) {
    const all = convexFaces(points);
    /* keep only the points on the surface */
    const used = [...new Set(all.flat())];
    const faces = all.map((f) => f.map((i) => used.indexOf(i)));
    const verts = used.map((i) => points[i]!);
    /* distance from the centre to the nearest face: the most an edge can be rounded */
    const inner = Math.min(...faces.map((f) => Math.abs(dot3(normalOf(verts, [f[0]!, f[1]!, f[2]!]), verts[f[0]!]!))));
    if (hulls.size > 80) hulls.clear();
    hulls.set(key, (found = { verts, faces, inner }));
  }
  return found;
}

function solid(extra: Parameter[], points: (v: ParamValues) => P3[]): GeometryDefinition {
  const scaled = (v: ParamValues) =>
    solidOf(points(v).map((p): P3 => [r4(p[0] * num(v, "width")), r4(p[1] * num(v, "height")), r4(p[2] * num(v, "depth"))]));
  const size = (id: string, label: string) => range("Dimensions", id, label, 1, 0.3, 2, 0.01, { unit: "×" });
  return define([
    size("width", "Width"),
    size("height", "Height"),
    size("depth", "Depth"),
    ...extra,
    range("Bevel", "bevel", "Bevel", 0, 0, 0.25, 0.005, { limit: (v) => scaled(v).inner * 0.8 }),
    count("Bevel", "bevelSegments", "Bevel segments", 3, 1, 8, { when: (v) => num(v, "bevel") > 0 }),
    count("Detail", "detail", "Mesh detail", 2, 1, 4),
    flatShading((v) => num(v, "bevel") > 0),
  ], (v) => {
    const s = scaled(v);
    const bevel = num(v, "bevel") >= 0.004 ? num(v, "bevel") : 0;
    return ["rpoly", s.verts, s.faces, bevel, num(v, "bevelSegments"), POLY_DETAIL[num(v, "detail") - 1]!];
  });
}

const PHI = (1 + Math.sqrt(5)) / 2;
const signs = [-1, 1];
const cycle = (a: number, b: number, c: number): P3[] => [[a, b, c], [c, a, b], [b, c, a]];
const scaleBy = (points: P3[], k: number): P3[] => points.map((p) => [p[0] * k, p[1] * k, p[2] * k]);

const POLYHEDRA: Record<string, GeometryDefinition> = {
  triangle: solid([
    count("Shape", "sides", "Sides", 3, 3, 8),
    range("Shape", "length", "Prism length", 0.44, 0.1, 1.2),
  ], (v) => [-1, 1].flatMap((s) => regular(num(v, "sides"), 0.66).map(([x, y]): P3 => [x, y, (s * num(v, "length")) / 2]))),
  pyramid: solid([
    count("Shape", "sides", "Base sides", 4, 3, 8),
    range("Shape", "rise", "Rise", 0.86, 0.3, 1.4),
  ], (v) => {
    const h = num(v, "rise") / 2;
    return [...ringAt(num(v, "sides"), 0.6, 0.09 - h, Math.PI / 4), [0, 0.09 + h, 0]];
  }),
  tetrahedron: solid([], () => [[0.4, 0.4, 0.4], [0.4, -0.4, -0.4], [-0.4, 0.4, -0.4], [-0.4, -0.4, 0.4]]),
  octahedron: solid([], () => [[0.6, 0, 0], [-0.6, 0, 0], [0, 0.6, 0], [0, -0.6, 0], [0, 0, 0.6], [0, 0, -0.6]]),
  gem: solid([
    count("Shape", "sides", "Sides", 4, 4, 12),
    range("Shape", "crown", "Top point", 0.7, 0.2, 1),
    range("Shape", "pavilion", "Bottom point", 0.7, 0.2, 1),
  ], (v) => [...ringAt(num(v, "sides"), 0.5, 0), [0, num(v, "crown"), 0], [0, -num(v, "pavilion"), 0]]),
  diamond: solid([
    range("Shape", "sides", "Facets", 16, 8, 24, 2),
    range("Shape", "table", "Table size", 0.3, 0.12, 0.5),
    range("Shape", "crown", "Crown height", 0.17, 0.06, 0.4),
    range("Shape", "pavilion", "Pavilion depth", 0.52, 0.2, 0.9),
  ], (v) => {
    const n = 2 * Math.round(num(v, "sides") / 2);
    return [...ringAt(n / 2, num(v, "table"), 0.11 + num(v, "crown")), ...ringAt(n, 0.56, 0.11, Math.PI / n), ...ringAt(n, 0.56, 0.06, Math.PI / n), [0, 0.06 - num(v, "pavilion"), 0]];
  }),
  dodecahedron: solid([], () => scaleBy([
    ...signs.flatMap((x) => signs.flatMap((y) => signs.map((z): P3 => [x, y, z]))),
    ...signs.flatMap((a) => signs.flatMap((b) => cycle(0, a / PHI, b * PHI))),
  ], 0.34)),
  icosahedron: solid([], () => scaleBy(signs.flatMap((a) => signs.flatMap((b) => cycle(0, a, b * PHI))), 0.33)),
  crystal: solid([
    count("Shape", "sides", "Sides", 6, 3, 12),
    range("Shape", "body", "Body length", 0.64, 0.2, 1.2),
    range("Shape", "crown", "Top point", 0.4, 0.1, 0.8),
    range("Shape", "pavilion", "Bottom point", 0.32, 0.1, 0.8),
  ], (v) => {
    const n = num(v, "sides"), body = num(v, "body"), low = -0.02 - body / 2, high = -0.02 + body / 2;
    return [...ringAt(n, 0.28, low), ...ringAt(n, 0.3, high), [0, low - num(v, "pavilion"), 0], [0, high + num(v, "crown"), 0]];
  }),
  rock: solid([
    count("Shape", "points", "Stone points", 22, 10, 40),
    range("Shape", "rough", "Roughness", 0.14, 0, 0.3),
    count("Shape", "seed", "Variation", 0, 0, 50),
  ], (v) => seq(num(v, "points")).map((i): P3 => {
    const n = num(v, "points"), seed = num(v, "seed");
    const y = 1 - (2 * (i + 0.5)) / n, q = Math.sqrt(1 - y * y);
    const r = 0.46 + num(v, "rough") * Math.abs(Math.sin(i * 12.9898 + seed) * Math.cos(i * 4.1 + seed * 2.3));
    return [Math.cos(i * 2.39996) * q * r * 1.15, y * r * 0.85, Math.sin(i * 2.39996) * q * r];
  })),
};

/* ───────── flat shapes: an outline pushed into a solid ───────── */

const FLAT_DETAIL = [0.12, 0.07, 0.045, 0.03];
const PROFILES = [["round", "Round"], ["flat", "Chamfer"], ["cove", "Cove"]] as const;
const STYLE: Record<string, number> = { round: 0, flat: 1, cove: 2 };

const area = (loop: number[][]): number =>
  loop.reduce((s, p, i) => s + p[0]! * loop[(i + 1) % loop.length]![1]! - loop[(i + 1) % loop.length]![0]! * p[1]!, 0) / 2;

/** Indices of the points that are not on top of the one before. */
function distinct(loop: number[][]): number[] {
  const near = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 1e-5;
  const keep: number[] = [];
  loop.forEach((p, i) => {
    if (!keep.length || !near(p, loop[keep[keep.length - 1]!]!)) keep.push(i);
  });
  while (keep.length > 1 && near(loop[keep[0]!]!, loop[keep[keep.length - 1]!]!)) keep.pop();
  return keep;
}

function segmentGap(a: number[], b: number[], c: number[], d: number[]): number {
  const side = (p: number[], q: number[], s: number[]) => Math.sign((q[0]! - p[0]!) * (s[1]! - p[1]!) - (q[1]! - p[1]!) * (s[0]! - p[0]!));
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  const to = (p: number[], q: number[], s: number[]) => {
    const x = q[0]! - p[0]!, y = q[1]! - p[1]!, t = Math.max(0, Math.min(1, ((s[0]! - p[0]!) * x + (s[1]! - p[1]!) * y) / (x * x + y * y || 1)));
    return Math.hypot(p[0]! + x * t - s[0]!, p[1]! + y * t - s[1]!);
  };
  return Math.min(to(a, b, c), to(a, b, d), to(c, d, a), to(c, d, b));
}

/** True while the outline inset by d is still one clean shape. */
export function insetIsClean(loop: number[][], d: number): boolean {
  const moved = insetLoop(loop, d);
  const list = distinct(moved).map((i) => moved[i]!);
  const n = list.length;
  if (n < 3 || area(list) < area(loop) * 0.08) return false;
  /* segments whose boxes are apart cannot touch: most pairs end here */
  const boxes = list.map((a, i) => {
    const b = list[(i + 1) % n]!;
    return [Math.min(a[0]!, b[0]!) - 2e-4, Math.max(a[0]!, b[0]!) + 2e-4, Math.min(a[1]!, b[1]!) - 2e-4, Math.max(a[1]!, b[1]!) + 2e-4];
  });
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const p = boxes[i]!, q = boxes[j]!;
    if (p[0]! > q[1]! || q[0]! > p[1]! || p[2]! > q[3]! || q[2]! > p[3]!) continue;
    if (segmentGap(list[i]!, list[(i + 1) % n]!, list[j]!, list[(j + 1) % n]!) < 2e-4) return false;
  }
  return true;
}

const safe = new Map<string, number>();

/** The widest bevel this outline can take. */
export function safeBevel(loop: number[][]): number {
  const key = JSON.stringify(loop);
  let found = safe.get(key);
  if (found === undefined) {
    /* in steps of 0.005 up to 0.25; halving keeps this quick enough to run while a slider moves */
    let low = 0, high = 50;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (insetIsClean(loop, mid * 0.005)) low = mid;
      else high = mid - 1;
    }
    /* a narrower inset can still fail between two that work */
    while (low > 0 && !insetIsClean(loop, (low >> 1) * 0.005)) low >>= 2;
    low *= 0.005;
    if (safe.size > 80) safe.clear();
    safe.set(key, (found = r4(low)));
  }
  return found;
}

function prismSpec(outline: number[][], v: ParamValues, depth: number, h: number): ShapeSpec {
  const ordered = area(outline) > 0 ? outline : [...outline].reverse();
  const points = ordered.map((p) => [r4(p[0]!), r4(p[1]!)]);
  const loop = distinct(points).map((i) => points[i]!);
  const bevel = num(v, "bevel") >= 0.004 ? num(v, "bevel") : 0;
  const face = insetLoop(loop, bevel);
  const keep = distinct(face);
  /* a bevel of half the width leaves no flat face: there is nothing to fill */
  const flatFace = keep.length >= 3 && area(keep.map((i) => face[i]!)) > 1e-7;
  const cap = flatFace ? triangulate(keep.map((i) => face[i]!)).map((i) => keep[i]!) : [];
  return ["prism", loop, depth, bevel, cap, num(v, "bevelSegments"), STYLE[v.profile as string] ?? 0, h];
}

const bevelControls = (bevel: number, limit: (v: ParamValues) => number, steps: number): Parameter[] => [
  range("Bevel", "bevel", "Bevel", bevel, 0, 0.25, 0.005, { limit }),
  count("Bevel", "bevelSegments", "Bevel segments", steps, 1, 12, { when: (v) => num(v, "bevel") > 0 }),
  select("Bevel", "profile", "Bevel profile", "round", PROFILES, { when: (v) => num(v, "bevel") > 0 }),
];

interface Flat {
  depth: number;
  bevel: number;
  extra?: Parameter[];
  outline: (v: ParamValues) => number[][];
}

function flat(d: Flat): GeometryDefinition {
  const scaled = (v: ParamValues): number[][] => d.outline(v).map((p) => [r4(p[0]! * num(v, "width")), r4(p[1]! * num(v, "height"))]);
  const ccw = (loop: number[][]) => (area(loop) > 0 ? loop : [...loop].reverse());
  return define([
    range("Dimensions", "width", "Width", 1, 0.4, 1.8, 0.01, { unit: "×" }),
    range("Dimensions", "height", "Height", 1, 0.4, 1.8, 0.01, { unit: "×" }),
    range("Dimensions", "depth", "Depth", d.depth, 0.04, 1),
    ...(d.extra ?? []),
    ...bevelControls(d.bevel, (v) => Math.min(num(v, "depth") / 2, safeBevel(ccw(scaled(v)))), 4),
    count("Detail", "detail", "Mesh detail", 2, 1, 4),
    flatShading(),
  ], (v) => prismSpec(scaled(v), v, num(v, "depth"), FLAT_DETAIL[num(v, "detail") - 1]!));
}

/** A rectangle with its own corner radius, apart from the bevel of its front and back edges. */
function roundedRect(w: number, h: number, radius: number): number[][] {
  const x = w / 2, y = h / 2, r = radius >= 0.004 ? radius : 0;
  if (!r) return [[x, y], [-x, y], [-x, -y], [x, -y]];
  return [[x - r, y - r, 0], [r - x, y - r, 1], [r - x, r - y, 2], [x - r, r - y, 3]].flatMap(([cx, cy, q]) =>
    seq(11).map((i) => {
      const a = ((q! + i / 10) * Math.PI) / 2;
      return [cx! + Math.cos(a) * r, cy! + Math.sin(a) * r];
    }));
}

function box(w: number, h: number, depth: number, round: number): GeometryDefinition {
  return define([
    range("Dimensions", "width", "Width", w, 0.15, 1.6),
    range("Dimensions", "height", "Height", h, 0.15, 1.6),
    range("Dimensions", "depth", "Depth", depth, 0.06, 1.6),
    range("Shape", "corner", "Corner radius", round, 0, 0.8, 0.005, { limit: (v) => Math.min(num(v, "width"), num(v, "height")) / 2 }),
    ...bevelControls(round, (v) => Math.min(num(v, "width"), num(v, "height"), num(v, "depth")) / 2, 8),
    count("Detail", "detail", "Face subdivisions", 3, 1, 4),
    flatShading(),
  ], (v) => prismSpec(roundedRect(num(v, "width"), num(v, "height"), num(v, "corner")), v, num(v, "depth"), FLAT_DETAIL[num(v, "detail") - 1]!));
}

const spokes = (n: number, radius: (i: number, a: number) => number, turn = 0): P2[] =>
  seq(n).map((i) => {
    const a = turn + (i / n) * TAU;
    return [Math.cos(a) * radius(i, a), Math.sin(a) * radius(i, a)];
  });

const heart = (): P2[] => seq(56).map((i): P2 => {
  const t = (i / 56) * TAU;
  return [Math.sin(t) ** 3 * 0.55, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 29 + 0.04];
});

const FLATS: Record<string, GeometryDefinition> = {
  hexagon: flat({ depth: 0.34, bevel: 0.06, extra: [count("Shape", "sides", "Sides", 6, 3, 12)], outline: (v) => regular(num(v, "sides"), 0.56, 0) }),
  star: flat({
    depth: 0.26,
    bevel: 0.05,
    extra: [count("Shape", "points", "Points", 5, 3, 16), range("Shape", "inner", "Inner radius", 0.4375, 0.2, 0.9)],
    outline: (v) => spokes(num(v, "points") * 2, (i) => (i % 2 ? 0.64 * num(v, "inner") : 0.64), Math.PI / 2),
  }),
  heart: flat({ depth: 0.3, bevel: 0.08, outline: heart }),
  plus: flat({
    depth: 0.32,
    bevel: 0.06,
    extra: [range("Shape", "arm", "Arm width", 0.19, 0.06, 0.45)],
    outline: (v) => {
      const a = num(v, "arm"), e = 0.56;
      return [[-a, -e], [a, -e], [a, -a], [e, -a], [e, a], [a, a], [a, e], [-a, e], [-a, a], [-e, a], [-e, -a], [-a, -a]];
    },
  }),
  arrow: flat({
    depth: 0.26,
    bevel: 0.05,
    extra: [
      range("Shape", "head", "Head width", 0.42, 0.2, 0.6),
      range("Shape", "shaft", "Shaft width", 0.17, 0.05, 0.4, 0.01, { limit: (v) => num(v, "head") - 0.04 }),
    ],
    outline: (v) => {
      const s = num(v, "shaft"), h = num(v, "head");
      return [[-0.56, -s], [0.04, -s], [0.04, -h], [0.6, 0], [0.04, h], [0.04, s], [-0.56, s]];
    },
  }),
  bolt: flat({ depth: 0.22, bevel: 0.04, outline: () => [[0.06, 0.66], [-0.36, -0.06], [-0.05, -0.06], [-0.16, -0.66], [0.38, 0.1], [0.07, 0.1], [0.3, 0.66]] }),
  moon: flat({ depth: 0.24, bevel: 0.03, outline: moon }),
  gear: flat({
    depth: 0.24,
    bevel: 0.025,
    extra: [count("Shape", "teeth", "Teeth", 10, 4, 24), range("Shape", "tooth", "Tooth depth", 0.16, 0.04, 0.3)],
    outline: (v) => {
      const n = num(v, "teeth"), root = 0.59 - num(v, "tooth");
      return seq(n).flatMap((i) => {
        const at = (s: number, r: number): P2 => [Math.cos(((i + s) / n) * TAU) * r, Math.sin(((i + s) / n) * TAU) * r];
        return [at(0, root), at(0.18, 0.59), at(0.5, 0.59), at(0.68, root)];
      });
    },
  }),
  flower: flat({
    depth: 0.24,
    bevel: 0.06,
    extra: [count("Shape", "petals", "Petals", 6, 3, 12), range("Shape", "petal", "Petal depth", 0.22, 0.02, 0.35)],
    outline: (v) => {
      const petals = num(v, "petals"), deep = num(v, "petal");
      return spokes(Math.max(96, petals * 12), (_, a) => 0.6 - deep + deep * Math.abs(Math.cos((petals / 2) * a)));
    },
  }),
  cloud: flat({ depth: 0.32, bevel: 0.09, outline: cloud }),
};

/* ───────── rings, knots and other tubes ───────── */

/* five decimals: coarser rounding makes finely cut paths jagged enough to fold the tube */
const r5 = (x: number): number => Math.round(x * 1e5) / 1e5;
const path = (n: number, at: (t: number) => P3, closed = true): P3[] =>
  seq(closed ? n : n + 1).map((i) => at(i / n).map(r5) as P3);

const tubeSpec = (points: P3[], radius: number | number[], closed: boolean, sx = 1, sy = 1, twist = 0, segments = 28): ShapeSpec =>
  ["tube", points, radius, closed ? 1 : 0, sx, sy, twist, segments];

const tubeSides = (value = 28): Parameter => range("Detail", "minorSegments", "Tube segments", value, 4, 48, 2);
const even = (n: number): number => 2 * Math.round(n / 2);

function torus(major: number, minor: number, segments: number, section = 1, twist = 0): GeometryDefinition {
  return define([
    range("Dimensions", "major", "Major radius", major, 0.15, 0.8),
    range("Dimensions", "minor", "Minor radius", minor, 0.02, 0.35, 0.005, { limit: (v) => num(v, "major") * 0.95 }),
    ...STRETCH,
    range("Shape", "arc", "Arc angle", 360, 20, 360, 1, { unit: "°" }),
    range("Shape", "section", "Section flatness", section, 0.08, 1),
    range("Shape", "twist", "Twist", twist, 0, 8, 0.5, { when: (v) => num(v, "section") < 1 || num(v, "minorSegments") <= 8 }),
    count("Detail", "majorSegments", "Major segments", segments, 8, 240),
    tubeSides(),
    flatShading(),
  ], (v) => {
    const R = num(v, "major"), arc = num(v, "arc"), closed = arc >= 360;
    /* the segment count is for a full circle, so a short arc is cut just as finely, not finer */
    const n = closed ? num(v, "majorSegments") : Math.max(4, Math.ceil((num(v, "majorSegments") * arc) / 360));
    const points = path(n, (t) => [Math.cos(t * arc * DEG) * R, Math.sin(t * arc * DEG) * R, 0], closed);
    return tubeSpec(points, num(v, "minor"), closed, 1, num(v, "section"), num(v, "twist"), even(num(v, "minorSegments")));
  });
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

function knot(lobes: number, thickness: number): GeometryDefinition {
  return define([
    range("Dimensions", "radius", "Radius", 0.36, 0.2, 0.5),
    range("Dimensions", "thickness", "Thickness", thickness, 0.02, 0.14, 0.005),
    ...STRETCH,
    count("Shape", "p", "Windings", 2, 2, 5),
    count("Shape", "q", "Lobes", lobes, 2, 9),
    range("Shape", "spread", "Spread", 0.14, 0.04, 0.2),
    range("Shape", "lift", "Weave height", 0.2, 0.04, 0.35),
    count("Detail", "pathSegments", "Path segments", 220, 60, 400),
    tubeSides(),
    flatShading(),
  ], (v) => {
    const p = num(v, "p"), q = num(v, "q"), R = num(v, "radius"), spread = num(v, "spread"), lift = num(v, "lift");
    /* windings and lobes with a common divisor make linked loops rather than one knot traced twice */
    const loops = gcd(p, q), n = Math.ceil(num(v, "pathSegments") / loops);
    const loop = (k: number): ShapeSpec => tubeSpec(path(n, (t) => {
      const around = (t * TAU * p) / loops, wave = (t * TAU * q) / loops + (TAU * k) / loops;
      const r = R + spread * Math.cos(wave);
      return [r * Math.cos(around), r * Math.sin(around), lift * Math.sin(wave)];
    }), num(v, "thickness"), true, 1, 1, 0, even(num(v, "minorSegments")));
    return loops === 1 ? loop(0) : ["group", seq(loops).map((k) => [loop(k), [0, 0, 0]])];
  });
}

const spring = define([
  range("Dimensions", "radius", "Coil radius", 0.32, 0.12, 0.6),
  range("Dimensions", "rise", "Length", 1.1, 0.3, 1.6),
  range("Dimensions", "thickness", "Thickness", 0.07, 0.015, 0.15, 0.005, { limit: (v) => Math.min((num(v, "rise") / num(v, "turns")) * 0.47, num(v, "radius") * 0.9) }),
  ...STRETCH,
  range("Shape", "turns", "Turns", 4, 1, 10, 0.5),
  tubeSides(),
  flatShading(),
], (v) => {
  const R = num(v, "radius"), h = num(v, "rise"), turns = num(v, "turns");
  const points = path(Math.round(turns * 50), (t) => [Math.cos(t * TAU * turns) * R, t * h - h / 2, Math.sin(t * TAU * turns) * R], false);
  return tubeSpec(points, num(v, "thickness"), false, 1, 1, 0, even(num(v, "minorSegments")));
});

const infinity = define([
  range("Dimensions", "span", "Span", 0.66, 0.35, 0.9),
  range("Dimensions", "loop", "Loop size", 0.75, 0.3, 1.2),
  range("Dimensions", "thickness", "Thickness", 0.105, 0.03, 0.16, 0.005),
  ...STRETCH,
  range("Shape", "lift", "Crossing gap", 0.1, 0, 0.35),
  count("Detail", "pathSegments", "Path segments", 180, 40, 360),
  tubeSides(),
  flatShading(),
], (v) => tubeSpec(path(num(v, "pathSegments"), (t) => {
  const a = t * TAU, k = 1 + Math.sin(a) ** 2;
  return [(num(v, "span") * Math.cos(a)) / k, (num(v, "loop") * Math.sin(a) * Math.cos(a)) / k, num(v, "lift") * Math.sin(a)];
}), num(v, "thickness"), true, 1, 1, 0, even(num(v, "minorSegments"))));

const seashell = define([
  ...STRETCH,
  range("Shape", "turns", "Turns", 2.5, 1, 3.5, 0.25),
  range("Shape", "growth", "Growth", 0.14, 0.06, 0.2, 0.005, { limit: (v) => 0.45 / num(v, "turns") }),
  range("Shape", "swell", "Thickness", 0.55, 0.2, 0.7),
  range("Shape", "rise", "Spire", 0.34, 0, 0.8),
  count("Detail", "pathSegments", "Path segments", 180, 40, 360),
  tubeSides(),
  flatShading(),
], (v) => {
  const n = num(v, "pathSegments"), turns = num(v, "turns");
  const grow = (t: number): number => 0.05 * Math.exp(num(v, "growth") * t * turns * TAU);
  const points = path(n, (t) => [Math.cos(t * turns * TAU) * grow(t), Math.sin(t * turns * TAU) * grow(t), t * t * num(v, "rise") - 0.1], false);
  return tubeSpec(points, seq(n + 1).map((i) => r3(grow(i / n) * num(v, "swell"))), false, 1, 1, 0, even(num(v, "minorSegments")));
});

/* ───────── organic ───────── */

const DENSITY = [0.5, 0.75, 1, 1.35];

interface Blob {
  radius: number;
  amp: number;
  freq: number;
  mode: number;
  spikes: number;
  controls: Parameter[];
}

function blob(d: Blob): GeometryDefinition {
  return define([
    ...STRETCH,
    ...d.controls,
    count("Shape", "seed", "Variation", 0, 0, 50),
    count("Detail", "detail", "Mesh detail", 3, 1, 4),
    flatShading(),
  ], (v) => ["blob", d.radius, num(v, "amp"), num(v, "freq"), d.mode, (v.spikes as number) ?? d.spikes, num(v, "seed"), DENSITY[num(v, "detail") - 1]!]);
}

const ball = (radius: number): ShapeSpec => ["blob", radius, 0, 0, 0];
const rod = (a: P3, b: P3, radius: number): ShapeSpec =>
  tubeSpec(seq(13).map((i) => a.map((x, k) => r3(x + ((b[k]! - x) * i) / 12)) as P3), radius, false);

const molecule = define([
  ...STRETCH,
  range("Shape", "core", "Core size", 0.23, 0.1, 0.35),
  range("Shape", "atom", "Atom size", 0.14, 0.06, 0.24),
  range("Shape", "reach", "Bond length", 0.485, 0.3, 0.75, 0.005),
  range("Shape", "bond", "Bond thickness", 0.045, 0.015, 0.09, 0.005),
], (v) => {
  const k = r3(num(v, "reach") / Math.sqrt(3));
  const arms = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as P3[]).map((p) => p.map((x) => x * k) as P3);
  return ["group", [
    [ball(num(v, "core")), [0, 0, 0]],
    ...arms.map((p) => [ball(num(v, "atom")), p]),
    ...arms.map((p) => [rod([0, 0, 0], p, num(v, "bond")), [0, 0, 0]]),
  ]];
});

const dumbbell = define([
  ...STRETCH,
  range("Shape", "weight", "Weight size", 0.25, 0.1, 0.4),
  range("Shape", "span", "Span", 0.88, 0.5, 1.3),
  range("Shape", "bar", "Bar thickness", 0.09, 0.03, 0.18, 0.005),
], (v) => {
  const x = num(v, "span") / 2, end = r3(x - 0.14);
  return ["group", [
    [ball(num(v, "weight")), [-x, 0, 0]],
    [ball(num(v, "weight")), [x, 0, 0]],
    [rod([-end, 0, 0], [end, 0, 0], num(v, "bar")), [0, 0, 0]],
  ]];
});

/* ───────── the table ───────── */

export const DEFINITIONS: Record<string, GeometryDefinition> = {
  sphere: sphere(),
  cube: box(0.92, 0.92, 0.92, 0.07),
  softcube: box(0.92, 0.92, 0.92, 0.2),
  slab: box(0.76, 1.08, 0.16, 0.07),
  pill: capsule(),
  cylinder: cylinder({ top: 0.4, bottom: 0.4, height: 1, bevel: 0.04 }),
  cone: cylinder({ top: 0.012, bottom: 0.518, height: 1.03, bevel: 0.03, lift: 0.075 }),
  disc: cylinder({ top: 0.59, bottom: 0.59, height: 0.18, bevel: 0.085 }),
  lens,
  dome,
  ...POLYHEDRA,
  ...FLATS,
  ring: torus(0.42, 0.17, 120),
  donut: torus(0.37, 0.24, 120),
  halo: torus(0.55, 0.05, 150),
  torusknot: knot(3, 0.105),
  cinquefoil: knot(5, 0.085),
  spring,
  infinity,
  mobius: torus(0.44, 0.22, 160, 0.16, 0.5),
  twistring: torus(0.42, 0.19, 180, 0.42, 3),
  seashell,
  drop,
  hourglass,
  vase,
  bell,
  saucer,
  blob: blob({ radius: 0.48, amp: 0.24, freq: 2.6, mode: 0, spikes: 30, controls: [
    range("Shape", "amp", "Lumpiness", 0.24, 0, 0.6),
    range("Shape", "freq", "Frequency", 2.6, 1, 8, 0.1),
  ] }),
  spiky: blob({ radius: 0.36, amp: 0.6, freq: 70, mode: 1, spikes: 30, controls: [
    range("Shape", "amp", "Spike length", 0.6, 0, 1),
    range("Shape", "freq", "Sharpness", 70, 20, 200, 1),
    count("Shape", "spikes", "Spikes", 30, 8, 60),
  ] }),
  bumpy: blob({ radius: 0.46, amp: 0.17, freq: 45, mode: 2, spikes: 48, controls: [
    range("Shape", "amp", "Bump height", 0.17, 0, 0.5),
    range("Shape", "freq", "Tightness", 45, 10, 120, 1),
    count("Shape", "spikes", "Bumps", 48, 10, 90),
  ] }),
  molecule,
  dumbbell,
};
