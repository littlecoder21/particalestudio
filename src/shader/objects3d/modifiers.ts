/** The modifier stack: what each modifier lets you change, and how a stack becomes work for the runtime. */
import { cleanOverrides, count, range, resolveValues, select, toggle, type Parameter, type ParamValues } from "./params";

export type ModifierType =
  | "subdivide" | "twist" | "bend" | "taper" | "shear" | "stretch"
  | "inflate" | "spherify" | "wave" | "noise" | "displace" | "smooth";

export interface Modifier {
  id: string;
  type: ModifierType;
  on: boolean;
  /** only what was moved from the default */
  values: ParamValues;
}

export interface ModifierDefinition {
  name: string;
  hint: string;
  /** the function in runtime/modifiers.js */
  run: string;
  parameters: Parameter[];
  args: (v: ParamValues) => Array<number | boolean>;
}

export const MAX_MODIFIERS = 8;

const G = "Modifier";
const DEG = Math.PI / 180;
const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const num = (v: ParamValues, id: string): number => v[id] as number;
const axis = (label = "Axis"): Parameter => select(G, "axis", label, "y", [["x", "X"], ["y", "Y"], ["z", "Z"]]);
const side = (v: ParamValues): number => "xyz".indexOf(v.axis as string);

export const MODIFIERS: Record<ModifierType, ModifierDefinition> = {
  subdivide: {
    name: "Subdivide",
    hint: "Adds triangles, so the modifiers below it bend smoothly.",
    run: "modSubdivide",
    parameters: [count(G, "detail", "Detail", 2, 1, 4)],
    args: (v) => [[0.14, 0.09, 0.06, 0.04][num(v, "detail") - 1]!],
  },
  twist: {
    name: "Twist",
    hint: "Turns the far end against the near end.",
    run: "modTwist",
    parameters: [axis(), range(G, "angle", "Angle", 120, -360, 360, 1, { unit: "°" })],
    args: (v) => [side(v), r4(num(v, "angle") * DEG)],
  },
  bend: {
    name: "Bend",
    hint: "Curls the shape along an axis.",
    run: "modBend",
    parameters: [axis(), range(G, "angle", "Angle", 70, -180, 180, 1, { unit: "°" })],
    args: (v) => [side(v), r4(num(v, "angle") * DEG)],
  },
  taper: {
    name: "Taper",
    hint: "Narrows or widens one end.",
    run: "modTaper",
    parameters: [axis(), range(G, "amount", "Amount", 0.6, -1, 1)],
    args: (v) => [side(v), num(v, "amount")],
  },
  shear: {
    name: "Shear",
    hint: "Slides the shape sideways the further along the axis it is.",
    run: "modShear",
    parameters: [axis(), range(G, "amount", "Amount", 0.35, -1, 1)],
    args: (v) => [side(v), num(v, "amount")],
  },
  stretch: {
    name: "Stretch",
    hint: "Pulls or squashes along an axis.",
    run: "modStretch",
    parameters: [axis(), range(G, "factor", "Length", 1.5, 0.3, 2.5, 0.01, { unit: "×" }), toggle(G, "keep", "Keep volume", true, { hint: "Gets thinner as it gets longer" })],
    args: (v) => [side(v), num(v, "factor"), v.keep === true],
  },
  inflate: {
    name: "Inflate",
    hint: "Puffs the surface out, or pulls it in.",
    run: "modInflate",
    parameters: [range(G, "amount", "Amount", 0.12, -0.12, 0.4)],
    args: (v) => [num(v, "amount")],
  },
  spherify: {
    name: "Spherify",
    hint: "Blends the shape towards a ball.",
    run: "modSpherify",
    parameters: [range(G, "amount", "Amount", 0.6, 0, 1)],
    args: (v) => [num(v, "amount")],
  },
  wave: {
    name: "Wave",
    hint: "Snakes the shape from side to side.",
    run: "modWave",
    parameters: [
      axis("Along"),
      range(G, "height", "Height", 0.12, 0, 0.4),
      range(G, "waves", "Waves", 1.5, 0.25, 6, 0.05),
      range(G, "phase", "Phase", 0, 0, 360, 1, { unit: "°" }),
    ],
    args: (v) => [side(v), num(v, "height"), num(v, "waves"), r4(num(v, "phase") * DEG)],
  },
  noise: {
    name: "Noise",
    hint: "Random, natural bumps.",
    run: "modNoise",
    parameters: [
      range(G, "strength", "Strength", 0.12, 0, 0.35, 0.005),
      range(G, "scale", "Frequency", 2.5, 0.5, 8, 0.1),
      count(G, "octaves", "Layers", 2, 1, 4),
      count(G, "seed", "Variation", 0, 0, 50),
    ],
    args: (v) => [num(v, "strength"), num(v, "scale"), num(v, "octaves"), num(v, "seed")],
  },
  displace: {
    name: "Displace",
    hint: "Presses a regular pattern into the surface.",
    run: "modDisplace",
    parameters: [
      select(G, "pattern", "Pattern", "rings", [["rings", "Rings"], ["dimples", "Dimples"], ["ridges", "Ridges"], ["bumps", "Bumps"]]),
      axis(),
      range(G, "strength", "Strength", 0.06, 0, 0.2, 0.005),
      range(G, "scale", "Frequency", 5, 1, 12, 0.1),
    ],
    args: (v) => [["rings", "dimples", "ridges", "bumps"].indexOf(v.pattern as string), num(v, "strength"), num(v, "scale"), side(v)],
  },
  smooth: {
    name: "Smooth",
    hint: "Relaxes corners and bumps.",
    run: "modSmooth",
    parameters: [range(G, "strength", "Strength", 0.6, 0, 1), count(G, "rounds", "Passes", 4, 1, 12)],
    args: (v) => [num(v, "strength"), num(v, "rounds")],
  },
};

export const MODIFIER_TYPES = Object.keys(MODIFIERS) as ModifierType[];

let serial = 0;
export const newModifier = (type: ModifierType, values: ParamValues = {}): Modifier => ({
  id: `m${Date.now().toString(36)}${(serial++).toString(36)}`,
  type,
  on: true,
  values: cleanOverrides(MODIFIERS[type].parameters, values),
});

export const modifierValues = (mod: Modifier): ParamValues => resolveValues(MODIFIERS[mod.type].parameters, mod.values);

/** Makes a stored stack safe to use. */
export function cleanModifiers(raw: unknown): Modifier[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_MODIFIERS).flatMap((entry) => {
    const item = entry as Partial<Modifier> | null;
    if (!item || typeof item.type !== "string" || !Object.prototype.hasOwnProperty.call(MODIFIERS, item.type)) return [];
    const fresh = newModifier(item.type, item.values);
    return [{ ...fresh, id: typeof item.id === "string" ? item.id : fresh.id, on: item.on !== false }];
  });
}

/** [runtime function, ...args] for every modifier that is switched on, in stack order. */
export function compileModifiers(mods: readonly Modifier[] = []): Array<Array<string | number | boolean>> {
  return mods.filter((m) => m.on).map((m) => [MODIFIERS[m.type].run, ...MODIFIERS[m.type].args(modifierValues(m))]);
}

/** Ready-made stacks. */
export const MODIFIER_PRESETS: ReadonlyArray<{ name: string; stack: ReadonlyArray<readonly [ModifierType, ParamValues]> }> = [
  { name: "Twisted", stack: [["subdivide", {}], ["twist", { angle: 160 }]] },
  { name: "Melted", stack: [["noise", { strength: 0.14, scale: 1.4 }], ["taper", { amount: 0.3 }]] },
  { name: "Coral", stack: [["subdivide", { detail: 3 }], ["noise", { strength: 0.2, scale: 5, octaves: 1 }]] },
  { name: "Ribbed", stack: [["subdivide", { detail: 3 }], ["displace", { scale: 6 }]] },
  { name: "Arched", stack: [["subdivide", {}], ["bend", { angle: 120 }]] },
  { name: "Pebble", stack: [["spherify", { amount: 0.7 }], ["noise", { strength: 0.06, scale: 1.6 }], ["stretch", { factor: 0.75 }]] },
];
