/** The typed control lists behind every editor (geometry, modifiers, materials, lights): what can change, within which limits. */

export type ParamValue = number | boolean | string;
export type ParamValues = Record<string, ParamValue>;


export interface Parameter {
  id: string;
  label: string;
  /** the fold it sits in */
  group: string;
  type: "number" | "boolean" | "select" | "color";
  default: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  /** a tighter upper limit that depends on other values, so the geometry stays valid */
  limit?: (v: ParamValues) => number;
  options?: ReadonlyArray<{ value: string; label: string }>;
  /** hidden while it would change nothing */
  when?: (v: ParamValues) => boolean;
  unit?: "°" | "×";
  hint?: string;
  /** custom read-out */
  format?: (value: number) => string;
}

type Extra = Partial<Pick<Parameter, "limit" | "when" | "unit" | "hint" | "format">>;

export const range = (group: string, id: string, label: string, value: number, min: number, max: number, step = 0.01, extra: Extra = {}): Parameter =>
  ({ id, label, group, type: "number", default: value, min, max, step, ...extra });

/** A whole number. */
export const count = (group: string, id: string, label: string, value: number, min: number, max: number, extra: Extra = {}): Parameter =>
  range(group, id, label, value, min, max, 1, extra);

export const toggle = (group: string, id: string, label: string, value = false, extra: Extra = {}): Parameter =>
  ({ id, label, group, type: "boolean", default: value, ...extra });

export const select = (group: string, id: string, label: string, value: string, options: ReadonlyArray<readonly [string, string]>, extra: Extra = {}): Parameter =>
  ({ id, label, group, type: "select", default: value, options: options.map(([v, l]) => ({ value: v, label: l })), ...extra });

export const color = (group: string, id: string, label: string, value: string, extra: Extra = {}): Parameter =>
  ({ id, label, group, type: "color", default: value, ...extra });

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** A value of the right type inside the fixed range, or undefined when it cannot be read. */
function read(param: Parameter, value: unknown): ParamValue | undefined {
  if (param.type === "color") return typeof value === "string" && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
  if (param.type === "boolean") return typeof value === "boolean" ? value : undefined;
  if (param.type === "select") return param.options?.find((o) => o.value === value)?.value;
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const inside = clamp(value, param.min!, param.max!);
  return param.step! >= 1 ? Math.round(inside) : inside;
}

/** Keeps only the known values that differ from their defaults. */
export function cleanOverrides(params: readonly Parameter[], raw: unknown): ParamValues {
  const out: ParamValues = {};
  if (!raw || typeof raw !== "object") return out;
  for (const param of params) {
    const value = read(param, (raw as Record<string, unknown>)[param.id]);
    if (value !== undefined && value !== param.default) out[param.id] = value;
  }
  return out;
}

/** Every value the builder uses: defaults, then overrides, then the limits that depend on each other (in order). */
export function resolveValues(params: readonly Parameter[], overrides: ParamValues = {}): ParamValues {
  const values: ParamValues = {};
  for (const param of params) values[param.id] = read(param, overrides[param.id]) ?? param.default;
  for (const param of params) {
    if (!param.limit) continue;
    const value = values[param.id] as number;
    const max = effectiveMax(param, values);
    if (value > max) values[param.id] = max;
  }
  return values;
}

/** The slider's top end for the current values. */
export function effectiveMax(param: Parameter, values: ParamValues): number {
  if (!param.limit) return param.max!;
  const raw = clamp(param.limit(values), param.min!, param.max!);
  /* round down to the slider's step so the shown value is reachable */
  const step = param.step!;
  return Math.max(param.min!, Math.round(Math.floor(raw / step + 1e-6) * step * 1e4) / 1e4);
}
