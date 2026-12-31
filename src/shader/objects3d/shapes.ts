/**
 * The 50 built-in shapes. Each one is plain data: a geometry family from runtime/geometry.js plus its numbers,
 * so an export carries only the family it needs and the points of the shape you picked.
 */
import { miters } from "./runtime/geometry.js";
import type { ShapeSpec } from "./runtime/types";

export const SHAPE_GROUPS = ["Basic", "Polyhedra", "Flat", "Rings & knots", "Turned", "Organic"] as const;
export type ShapeGroup = (typeof SHAPE_GROUPS)[number];

export interface ShapeDef {
  id: string;
  name: string;
  group: ShapeGroup;
  /** built on first use and then reused (the stage caches meshes by this object) */
  spec: () => ShapeSpec;
}

type P2 = [number, number];
type P3 = [number, number, number];

const TAU = Math.PI * 2;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;
const round = <T extends number[]>(list: T[]): T[] => list.map((p) => p.map(r3) as T);
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

/* ───────── curves and outlines ───────── */

export function catmull(points: number[][], closed: boolean, perSpan: number): number[][] {
  const n = points.length;
  const at = (i: number): number[] => points[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const out: number[][] = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let s = 0; s < perSpan; s++) {
      const t = s / perSpan;
      out.push(b.map((_, k) => 0.5 * (2 * b[k]! + (c[k]! - a[k]!) * t + (2 * a[k]! - 5 * b[k]! + 4 * c[k]! - d[k]!) * t * t + (3 * b[k]! - a[k]! - 3 * c[k]! + d[k]!) * t * t * t)));
    }
  }
  if (!closed) out.push(points[n - 1]!);
  return out;
}

const curve = (n: number, fn: (t: number) => P3, closed = true): P3[] =>
  range(closed ? n : n + 1).map((i) => fn(i / n));

export const regular = (n: number, radius: number, turn = Math.PI / 2): P2[] =>
  range(n).map((i) => [Math.cos(turn + (i / n) * TAU) * radius, Math.sin(turn + (i / n) * TAU) * radius]);

const area = (loop: P2[]): number =>
  loop.reduce((sum, p, i) => sum + p[0] * loop[(i + 1) % loop.length]![1] - loop[(i + 1) % loop.length]![0] * p[1], 0) / 2;

/** Splits long edges so soft materials have vertices to move. */
function divide(loop: P2[], max = 0.07): P2[] {
  return loop.flatMap((a, i) => {
    const b = loop[(i + 1) % loop.length]!;
    const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / max));
    return range(k).map((s): P2 => [a[0] + ((b[0] - a[0]) * s) / k, a[1] + ((b[1] - a[1]) * s) / k]);
  });
}

/** Ear clipping for one simple counter-clockwise outline. */
export function triangulate(loop: number[][]): number[] {
  const left = loop.map((_, i) => i);
  const out: number[] = [];
  const turn = (a: number, b: number, c: number): number => {
    const [p, q, s] = [loop[a]!, loop[b]!, loop[c]!];
    return (q[0]! - p[0]!) * (s[1]! - p[1]!) - (q[1]! - p[1]!) * (s[0]! - p[0]!);
  };
  while (left.length > 3) {
    const n = left.length;
    let ear = -1;
    for (let i = 0; i < n && ear < 0; i++) {
      const [a, b, c] = [left[(i + n - 1) % n]!, left[i]!, left[(i + 1) % n]!];
      if (turn(a, b, c) <= 1e-9) continue;
      const blocked = left.some((p) => p !== a && p !== b && p !== c && turn(a, b, p) >= -1e-9 && turn(b, c, p) >= -1e-9 && turn(c, a, p) >= -1e-9);
      if (!blocked) ear = i;
    }
    if (ear < 0) ear = 0; // a degenerate outline: keep going instead of looping forever
    out.push(left[(ear + n - 1) % n]!, left[ear]!, left[(ear + 1) % n]!);
    left.splice(ear, 1);
  }
  out.push(...left);
  return out;
}

function flat(outline: P2[], depth = 0.3, bevel = 0.06): ShapeSpec {
  const ccw = area(outline) > 0 ? outline : [...outline].reverse();
  const loop = round(divide(ccw));
  const { miter } = miters(loop);
  const inset = loop.map((p, i) => [p[0] - miter[i]![0]! * bevel, p[1] - miter[i]![1]! * bevel]);
  return ["extrude", loop, depth, bevel, triangulate(inset)];
}

/* ───────── convex solids ───────── */

/** Faces of the convex hull of a small point cloud. */
export function hull(points: P3[]): number[][] {
  const faces: number[][] = [];
  const seen = new Set<string>();
  const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const n = points.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const a = points[i]!;
    let normal = cross(sub(points[j]!, a), sub(points[k]!, a));
    const length = Math.hypot(...normal);
    if (length < 1e-6) continue;
    normal = normal.map((v) => v / length) as P3;
    let sides = points.map((p) => dot(normal, sub(p, a)));
    if (sides.every((s) => s >= -0.004)) {
      normal = normal.map((v) => -v) as P3;
      sides = sides.map((s) => -s);
    }
    if (!sides.every((s) => s <= 0.004)) continue;
    const on = sides.flatMap((s, index) => (Math.abs(s) <= 0.004 ? [index] : []));
    const key = on.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    const centre = [0, 1, 2].map((m) => on.reduce((sum, index) => sum + points[index]![m]!, 0) / on.length) as P3;
    const u = sub(points[on[0]!]!, centre);
    const v = cross(normal, u);
    const angle = (index: number): number => Math.atan2(dot(sub(points[index]!, centre), v), dot(sub(points[index]!, centre), u));
    faces.push(on.sort((x, y) => angle(x) - angle(y)));
  }
  return faces;
}

const solid = (points: P3[]): ShapeSpec => {
  const verts = round(points);
  return ["poly", verts, hull(verts)];
};

const PHI = (1 + Math.sqrt(5)) / 2;
const signs = [-1, 1];
const cycle = (a: number, b: number, c: number): P3[] => [[a, b, c], [c, a, b], [b, c, a]];

export const ringAt = (n: number, radius: number, y: number, offset = 0): P3[] =>
  range(n).map((i) => [Math.cos(offset + (i / n) * TAU) * radius, y, Math.sin(offset + (i / n) * TAU) * radius]);

/* ───────── tubes and turned profiles ───────── */

const tube = (points: P3[], radius: number | number[], closed = true, sx = 1, sy = 1, twist = 0): ShapeSpec =>
  ["tube", round(points), radius, closed ? 1 : 0, sx, sy, twist];

const circle = (radius: number, n = 120): P3[] => curve(n, (t) => [Math.cos(t * TAU) * radius, Math.sin(t * TAU) * radius, 0]);

const knot = (lobes: number): P3[] =>
  curve(220, (t) => {
    const a = t * TAU;
    const r = 0.36 + 0.14 * Math.cos(lobes * a);
    return [r * Math.cos(2 * a), r * Math.sin(2 * a), 0.2 * Math.sin(lobes * a)];
  });

const lathe = (profile: number[][]): ShapeSpec => ["lathe", round(profile as P2[])];
const spun = (controls: number[][]): ShapeSpec => lathe(catmull(controls, false, 6).map(([r, y]) => [Math.max(0, r!), y!]));

const straight = (a: P3, b: P3, n = 12): P3[] =>
  range(n + 1).map((i) => a.map((v, k) => v + ((b[k]! - v) * i) / n) as P3);

const ball = (radius: number): ShapeSpec => ["blob", radius, 0, 0, 0];

/* ───────── the catalogue ───────── */

const shape = (group: ShapeGroup, id: string, name: string, make: () => ShapeSpec): ShapeDef => {
  let cached: ShapeSpec | null = null;
  return { id, name, group, spec: () => (cached ??= make()) };
};

const arc = (cx: number, cy: number, r: number, from: number, to: number, n: number): P2[] =>
  range(n + 1).map((i) => [cx + Math.cos(from + ((to - from) * i) / n) * r, cy + Math.sin(from + ((to - from) * i) / n) * r]);

export function moon(): P2[] {
  const [r1, r2, cx, cy] = [0.56, 0.47, 0.25, 0.13];
  const d = Math.hypot(cx, cy);
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const heading = Math.atan2(cy, cx);
  const open = Math.acos(a / r1) + 0.07;
  const inner = Math.acos((d - a) / r2) + 0.03;
  return [
    ...arc(0, 0, r1, heading + open, heading + TAU - open, 56),
    ...arc(cx, cy, r2, heading + Math.PI + inner, heading + Math.PI - inner, 36),
  ];
}

export function cloud(): P2[] {
  const puffs: Array<[number, number, number]> = [[-0.32, -0.04, 0.26], [-0.02, 0.12, 0.34], [0.32, -0.02, 0.25], [0, -0.08, 0.26]];
  return range(72).map((i) => {
    const a = (i / 72) * TAU;
    const [dx, dy] = [Math.cos(a), Math.sin(a)];
    let far = 0.1;
    for (const [x, y, r] of puffs) {
      const along = dx * x + dy * y;
      const under = along * along - x * x - y * y + r * r;
      if (under > 0) far = Math.max(far, along + Math.sqrt(under));
    }
    if (dy < 0) far = Math.min(far, 0.25 / -dy);
    return [dx * far, dy * far];
  });
}

export const SHAPES: ShapeDef[] = [
  shape("Basic", "sphere", "Sphere", () => ball(0.55)),
  shape("Basic", "cube", "Cube", () => ["box", 0.46, 0.46, 0.46, 0.07]),
  shape("Basic", "softcube", "Soft Cube", () => ["box", 0.46, 0.46, 0.46, 0.2]),
  shape("Basic", "slab", "Slab", () => ["box", 0.38, 0.54, 0.08, 0.07]),
  shape("Basic", "pill", "Pill", () => tube(straight([0, -0.3, 0], [0, 0.3, 0]), 0.3, false)),
  shape("Basic", "cylinder", "Cylinder", () => lathe([[0, -0.5], [0.36, -0.5], [0.39, -0.49], [0.4, -0.46], [0.4, 0.46], [0.39, 0.49], [0.36, 0.5], [0, 0.5]])),
  shape("Basic", "cone", "Cone", () => lathe([[0, -0.44], [0.47, -0.44], [0.5, -0.42], [0.49, -0.39], [0.02, 0.58], [0, 0.59]])),
  shape("Basic", "disc", "Disc", () => lathe([[0, -0.09], [0.52, -0.09], [0.57, -0.07], [0.59, 0], [0.57, 0.07], [0.52, 0.09], [0, 0.09]])),
  shape("Basic", "lens", "Lens", () => spun([[0, -0.2], [0.26, -0.17], [0.47, -0.09], [0.57, 0], [0.47, 0.09], [0.26, 0.17], [0, 0.2]])),
  shape("Basic", "dome", "Dome", () => lathe([[0, -0.22], [0.51, -0.22], ...range(17).map((i) => [Math.cos((i / 16) * (Math.PI / 2)) * 0.55, -0.19 + Math.sin((i / 16) * (Math.PI / 2)) * 0.52])])),

  shape("Polyhedra", "triangle", "Triangle", () => solid(([-0.22, 0.22] as const).flatMap((z) => regular(3, 0.66).map(([x, y]): P3 => [x, y, z])))),
  shape("Polyhedra", "pyramid", "Pyramid", () => solid([...ringAt(4, 0.6, -0.34, Math.PI / 4), [0, 0.52, 0]])),
  shape("Polyhedra", "tetrahedron", "Tetrahedron", () => solid([[0.4, 0.4, 0.4], [0.4, -0.4, -0.4], [-0.4, 0.4, -0.4], [-0.4, -0.4, 0.4]])),
  shape("Polyhedra", "octahedron", "Octahedron", () => solid([[0.6, 0, 0], [-0.6, 0, 0], [0, 0.6, 0], [0, -0.6, 0], [0, 0, 0.6], [0, 0, -0.6]])),
  shape("Polyhedra", "gem", "Gem", () => solid([[0.5, 0, 0], [-0.5, 0, 0], [0, 0.7, 0], [0, -0.7, 0], [0, 0, 0.5], [0, 0, -0.5]])),
  shape("Polyhedra", "diamond", "Diamond", () => solid([...ringAt(8, 0.3, 0.28), ...ringAt(16, 0.56, 0.11, Math.PI / 16), ...ringAt(16, 0.56, 0.06, Math.PI / 16), [0, -0.46, 0]])),
  shape("Polyhedra", "dodecahedron", "Dodecahedron", () => solid([
    ...signs.flatMap((x) => signs.flatMap((y) => signs.map((z): P3 => [x, y, z]))),
    ...signs.flatMap((a) => signs.flatMap((b) => cycle(0, a / PHI, b * PHI))),
  ].map((p) => p.map((v) => v * 0.34) as P3))),
  shape("Polyhedra", "icosahedron", "Icosahedron", () => solid(signs.flatMap((a) => signs.flatMap((b) => cycle(0, a, b * PHI))).map((p) => p.map((v) => v * 0.33) as P3))),
  shape("Polyhedra", "crystal", "Crystal", () => solid([...ringAt(6, 0.28, -0.34), ...ringAt(6, 0.3, 0.3), [0, -0.66, 0], [0, 0.7, 0]])),
  shape("Polyhedra", "rock", "Rock", () => solid(range(22).map((i): P3 => {
    const y = 1 - (2 * (i + 0.5)) / 22;
    const q = Math.sqrt(1 - y * y);
    const r = 0.46 + 0.14 * Math.abs(Math.sin(i * 12.9898) * Math.cos(i * 4.1));
    return [Math.cos(i * 2.39996) * q * r * 1.15, y * r * 0.85, Math.sin(i * 2.39996) * q * r];
  }))),

  shape("Flat", "hexagon", "Hexagon", () => flat(regular(6, 0.56, 0), 0.34)),
  shape("Flat", "star", "Star", () => flat(range(10).map((i): P2 => {
    const a = Math.PI / 2 + (i / 10) * TAU;
    const r = i % 2 ? 0.28 : 0.64;
    return [Math.cos(a) * r, Math.sin(a) * r];
  }), 0.26, 0.05)),
  shape("Flat", "heart", "Heart", () => flat(range(56).map((i): P2 => {
    const t = (i / 56) * TAU;
    return [Math.sin(t) ** 3 * 0.55, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 29 + 0.04];
  }), 0.3, 0.08)),
  shape("Flat", "plus", "Plus", () => flat([[-0.19, -0.56], [0.19, -0.56], [0.19, -0.19], [0.56, -0.19], [0.56, 0.19], [0.19, 0.19], [0.19, 0.56], [-0.19, 0.56], [-0.19, 0.19], [-0.56, 0.19], [-0.56, -0.19], [-0.19, -0.19]], 0.32)),
  shape("Flat", "arrow", "Arrow", () => flat([[-0.56, -0.17], [0.04, -0.17], [0.04, -0.42], [0.6, 0], [0.04, 0.42], [0.04, 0.17], [-0.56, 0.17]], 0.26, 0.05)),
  shape("Flat", "bolt", "Bolt", () => flat([[0.06, 0.66], [-0.36, -0.06], [-0.05, -0.06], [-0.16, -0.66], [0.38, 0.1], [0.07, 0.1], [0.3, 0.66]], 0.22, 0.04)),
  shape("Flat", "moon", "Crescent", () => flat(moon(), 0.24, 0.03)),
  shape("Flat", "gear", "Gear", () => flat(range(10).flatMap((i) => {
    const at = (s: number, r: number): P2 => [Math.cos(((i + s) / 10) * TAU) * r, Math.sin(((i + s) / 10) * TAU) * r];
    return [at(0, 0.43), at(0.18, 0.59), at(0.5, 0.59), at(0.68, 0.43)];
  }), 0.24, 0.025)),
  shape("Flat", "flower", "Flower", () => flat(range(96).map((i): P2 => {
    const a = (i / 96) * TAU;
    const r = 0.38 + 0.22 * Math.abs(Math.cos(3 * a));
    return [Math.cos(a) * r, Math.sin(a) * r];
  }), 0.24, 0.06)),
  shape("Flat", "cloud", "Cloud", () => flat(cloud(), 0.32, 0.09)),

  shape("Rings & knots", "ring", "Ring", () => tube(circle(0.42), 0.17)),
  shape("Rings & knots", "donut", "Donut", () => tube(circle(0.37), 0.24)),
  shape("Rings & knots", "halo", "Halo", () => tube(circle(0.55, 150), 0.05)),
  shape("Rings & knots", "torusknot", "Torus Knot", () => tube(knot(3), 0.105)),
  shape("Rings & knots", "cinquefoil", "Cinquefoil", () => tube(knot(5), 0.085)),
  shape("Rings & knots", "spring", "Spring", () => tube(curve(200, (t) => [Math.cos(t * TAU * 4) * 0.32, t * 1.1 - 0.55, Math.sin(t * TAU * 4) * 0.32], false), 0.07, false)),
  shape("Rings & knots", "infinity", "Infinity", () => tube(curve(180, (t) => {
    const a = t * TAU;
    const k = 1 + Math.sin(a) ** 2;
    return [(0.66 * Math.cos(a)) / k, (0.75 * Math.sin(a) * Math.cos(a)) / k, 0.1 * Math.sin(a)];
  }), 0.105)),
  shape("Rings & knots", "mobius", "Möbius", () => tube(circle(0.44, 160), 0.22, true, 1, 0.16, 0.5)),
  shape("Rings & knots", "twistring", "Twist Ring", () => tube(circle(0.42, 180), 0.19, true, 1, 0.42, 3)),
  shape("Rings & knots", "seashell", "Seashell", () => {
    const n = 180;
    const grow = (t: number): number => 0.05 * Math.exp(0.14 * t * Math.PI * 5);
    const points = curve(n, (t) => [Math.cos(t * Math.PI * 5) * grow(t), Math.sin(t * Math.PI * 5) * grow(t), t * t * 0.34 - 0.1], false);
    return tube(points, range(n + 1).map((i) => r3(grow(i / n) * 0.55)), false);
  }),

  shape("Turned", "drop", "Drop", () => lathe([...range(21).map((i) => {
    const a = -Math.PI / 2 + (i / 20) * (Math.PI * 2 / 3);
    return [Math.cos(a) * 0.4, Math.sin(a) * 0.4 - 0.16];
  }), [0.012, 0.63], [0, 0.64]])),
  shape("Turned", "hourglass", "Hourglass", () => lathe([[0, -0.6], [0.34, -0.6], [0.39, -0.57], [0.39, -0.52], [0.34, -0.49], [0.24, -0.33], [0.1, -0.1], [0.07, 0], [0.1, 0.1], [0.24, 0.33], [0.34, 0.49], [0.39, 0.52], [0.39, 0.57], [0.34, 0.6], [0, 0.6]])),
  shape("Turned", "vase", "Vase", () => spun([[0, -0.6], [0.25, -0.6], [0.39, -0.36], [0.4, -0.08], [0.23, 0.2], [0.13, 0.38], [0.17, 0.52], [0.26, 0.6], [0.2, 0.62], [0.09, 0.46], [0, 0.44]])),
  shape("Turned", "bell", "Bell", () => spun([[0, -0.3], [0.3, -0.34], [0.5, -0.48], [0.55, -0.42], [0.39, -0.28], [0.31, 0.06], [0.27, 0.28], [0.15, 0.42], [0, 0.46]])),
  shape("Turned", "saucer", "Saucer", () => spun([[0, -0.2], [0.24, -0.17], [0.58, -0.04], [0.62, 0.01], [0.52, 0.06], [0.27, 0.09], [0.22, 0.22], [0.12, 0.3], [0, 0.32]])),

  shape("Organic", "blob", "Blob", () => ["blob", 0.48, 0.24, 2.6, 0]),
  shape("Organic", "spiky", "Spiky", () => ["blob", 0.36, 0.6, 70, 1]),
  shape("Organic", "bumpy", "Bumpy", () => ["blob", 0.46, 0.17, 45, 2]),
  shape("Organic", "molecule", "Molecule", () => {
    const arms = ([[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]] as P3[]).map((p) => p.map((v) => r3(v * 0.28)) as P3);
    return ["group", [
      [ball(0.23), [0, 0, 0]],
      ...arms.map((p) => [ball(0.14), p]),
      ...arms.map((p) => [tube(straight([0, 0, 0], p, 8), 0.045, false), [0, 0, 0]]),
    ]];
  }),
  shape("Organic", "dumbbell", "Dumbbell", () => ["group", [
    [ball(0.25), [-0.44, 0, 0]],
    [ball(0.25), [0.44, 0, 0]],
    [tube(straight([-0.3, 0, 0], [0.3, 0, 0]), 0.09, false), [0, 0, 0]],
  ]]),
];

export const SHAPE_MAP: Record<string, ShapeDef> = Object.fromEntries(SHAPES.map((s) => [s.id, s]));

/** Every geometry family a spec calls, including the parts of a group. */
export function familiesOf(spec: ShapeSpec, into = new Set<string>()): Set<string> {
  /* an edited shape is a wrapper around the real family */
  if (spec[0] === "fit") {
    for (const [name] of (spec[7] as [string][] | undefined) ?? []) into.add(name);
    return familiesOf(spec[1] as ShapeSpec, into);
  }
  into.add(spec[0]);
  if (spec[0] === "group") for (const [part] of spec[1] as Array<[ShapeSpec, P3]>) familiesOf(part, into);
  return into;
}
