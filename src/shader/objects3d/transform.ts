/** Where an object sits beyond its layout spot: offset, rotation, per-axis scale, pivot and the object it follows. */
import { cleanOverrides, range, resolveValues, select, toggle, type Parameter, type ParamValues } from "./params";

const AXES = ["X", "Y", "Z"] as const;
const axes = (group: string, id: string, value: number, lo: number, hi: number, step: number, extra: Parameters<typeof range>[7] = {}): Parameter[] =>
  AXES.map((axis) => range(group, `${id}${axis}`, axis, value, lo, hi, step, extra));

export const TRANSFORM_PARAMS: Parameter[] = [
  toggle("Placement", "hold", "Hold still", false, { hint: "No spin, float or bumping: it stays exactly as set" }),
  /* only a turned object has axes of its own to move along */
  select("Placement", "space", "Position axes", "world", [["world", "World: the screen's axes"], ["local", "Local: the object's own axes"]], { when: (v) => !!(v.rotX || v.rotY || v.rotZ) }),
  ...axes("Position", "pos", 0, -4, 4, 0.05),
  ...axes("Rotation", "rot", 0, -180, 180, 1, { unit: "°" }),
  ...axes("Scale", "scale", 1, 0.2, 3, 0.01),
  ...axes("Pivot", "pivot", 0, -1, 1, 0.05),
];

export const cleanPose = (raw: unknown): ParamValues => cleanOverrides(TRANSFORM_PARAMS, raw);

/** Setting an angle pins the object, or the spin would carry the angle away at once. */
export function editPose(pose: ParamValues, id: string, value: number | boolean | string): ParamValues {
  const pin = id.startsWith("rot") && value !== 0;
  return cleanPose({ ...pose, [id]: value, ...(pin ? { hold: true } : {}) });
}

export interface RuntimeTransform {
  hold: number;
  local: number;
  off: number[];
  q: number[];
  k: number[];
  piv: number[];
  /** index of the followed object among the visible ones, -1 for none */
  parent: number;
}

const round = (v: number): number => Math.round(v * 10000) / 10000;

/** Rotation about X, then Y, then Z, as a quaternion [x, y, z, w]. */
export function quaternionOf(x: number, y: number, z: number): number[] {
  const half = Math.PI / 360;
  const [sx, cx, sy, cy, sz, cz] = [Math.sin(x * half), Math.cos(x * half), Math.sin(y * half), Math.cos(y * half), Math.sin(z * half), Math.cos(z * half)];
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ].map(round);
}

/** Null when the object is simply where its layout puts it. */
export function compileTransform(pose: ParamValues, parent: number): RuntimeTransform | null {
  if (parent < 0 && !Object.keys(pose).length) return null;
  const v = resolveValues(TRANSFORM_PARAMS, pose);
  const three = (id: string): number[] => AXES.map((axis) => round(v[`${id}${axis}`] as number));
  return {
    hold: v.hold === true ? 1 : 0,
    local: v.space === "local" ? 1 : 0,
    off: three("pos"),
    q: quaternionOf(v.rotX as number, v.rotY as number, v.rotZ as number),
    k: three("scale"),
    piv: three("pivot"),
    parent,
  };
}

interface Linked {
  id: string;
  parent: string;
}

/** Everything that follows `id`, directly or through others. */
export function followersOf(objects: readonly Linked[], id: string): Set<string> {
  const found = new Set<string>();
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of objects) {
      if (o.id !== id && !found.has(o.id) && (o.parent === id || found.has(o.parent))) {
        found.add(o.id);
        grew = true;
      }
    }
  }
  return found;
}

/** Moves objects' layout spots, taking whatever follows each one along by the same step. */
export function moveSpots<T extends Linked & { x: number; y: number }>(objects: readonly T[], spots: ReadonlyMap<string, { x: number; y: number }>): T[] {
  const steps = new Map<string, { x: number; y: number }>();
  for (const o of objects) {
    const to = spots.get(o.id);
    if (!to) continue;
    const step = { x: to.x - o.x, y: to.y - o.y };
    for (const id of followersOf(objects, o.id)) steps.set(id, step);
  }
  const inside = (v: number): number => Math.min(1, Math.max(0, v));
  return objects.map((o) => {
    const to = spots.get(o.id), step = steps.get(o.id);
    if (to) return { ...o, x: to.x, y: to.y };
    return step ? { ...o, x: inside(o.x + step.x), y: inside(o.y + step.y) } : o;
  });
}

/** Whether `child` may follow `parent` without the chain coming back round to the child. */
export function canFollow(objects: readonly Linked[], child: string, parent: string): boolean {
  const seen = new Set<string>([child]);
  for (let at = parent; at; at = objects.find((o) => o.id === at)?.parent ?? "") {
    if (seen.has(at)) return false;
    seen.add(at);
  }
  return true;
}
