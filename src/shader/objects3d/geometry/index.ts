/** A shape id plus the values you changed -> the spec the stage draws. */
import { fitScale, rawShape } from "../runtime/geometry.js";
import { modBend, modDisplace, modInflate, modNoise, modShear, modSmooth, modSpherify, modStretch, modSubdivide, modTaper, modTwist, modWave } from "../runtime/modifiers.js";
import { compileModifiers, type Modifier } from "../modifiers";
import { blob, box, extrude, group, lathe, poly, prism, revolve, rpoly, tube } from "../runtime/geometry.js";
import type { Families, ShapeSpec } from "../runtime/types";
import { SHAPES, SHAPE_MAP } from "../shapes";
import { DEFINITIONS } from "./definitions";
import { cleanOverrides, resolveValues, type Parameter, type ParamValues } from "../params";

export * from "../params";

/** shape builders and modifiers, looked up by the names a spec carries */
export const FAMILIES = {
  box, lathe, poly, extrude, tube, blob, group, prism, revolve, rpoly,
  modBend, modDisplace, modInflate, modNoise, modShear, modSmooth, modSpherify, modStretch, modSubdivide, modTaper, modTwist, modWave,
} as unknown as Families;

export const geometryParams = (shape: string): Parameter[] => DEFINITIONS[shape]?.parameters ?? [];

export const cleanGeometry = (shape: string, raw: unknown): ParamValues => cleanOverrides(geometryParams(shape), raw);

export const geometryValues = (shape: string, geo?: ParamValues): ParamValues => resolveValues(geometryParams(shape), geo);

const scales = new Map<string, number>();

/** The size factor of the preset, kept for its edited versions so that dimensions really change the size. */
function presetScale(id: string): number {
  let k = scales.get(id);
  if (k === undefined) scales.set(id, (k = fitScale(rawShape(FAMILIES, SHAPE_MAP[id]!.spec()))));
  return k;
}

/* The stage caches meshes by spec object, so equal values must return the same object. */
const CACHE_SIZE = 48;
const cache = new Map<string, ShapeSpec>();

export function shapeSpec(shape: string, geo?: ParamValues, mods?: readonly Modifier[]): ShapeSpec {
  const preset = SHAPE_MAP[shape] ?? SHAPES[0]!;
  const changed = cleanGeometry(preset.id, geo);
  /* untouched shapes are the original preset, byte for byte */
  const stack = compileModifiers(mods);
  if (!Object.keys(changed).length && !stack.length) return preset.spec();
  /* modified shapes are rebuilt from the parametric families, whose surfaces are closed */
  const key = `${preset.id}|${JSON.stringify(changed)}|${JSON.stringify(stack)}`;
  let spec = cache.get(key);
  if (spec) cache.delete(key);
  else {
    const built = DEFINITIONS[preset.id]!.build(geometryValues(preset.id, changed));
    spec = ["fit", built.shape, Math.round(presetScale(preset.id) * 1e5) / 1e5, ...built.stretch, built.flat ? 1 : 0];
    if (stack.length) spec.push(stack);
  }
  cache.set(key, spec);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return spec;
}
