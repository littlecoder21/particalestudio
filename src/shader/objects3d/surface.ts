/**
 * The controls behind a material beyond its four own sliders. Each kind lists only what changes its picture, and the
 * same list drives the editor, the stored overrides and the uniforms, so they cannot drift apart.
 */
import { cleanOverrides, color, range, resolveValues, type Parameter, type ParamValues } from "./params";
import type { MaterialDef, MaterialKind } from "./materials";

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const amount = (group: string, id: string, label: string, value = 0, max = 1, extra: Parameters<typeof range>[7] = {}): Parameter =>
  range(group, id, label, value, 0, max, 0.01, { format: percent, ...extra });

/** Glass, water, ice and soap show what is behind them, so their transmission starts full. */
export const CLEAR_KINDS: readonly MaterialKind[] = ["glass", "water", "ice", "bubble"];

const ALL: Record<string, Parameter> = Object.fromEntries(
  [
    amount("Surface", "metallic", "Metallic"),
    amount("Surface", "roughness", "Roughness"),
    amount("Surface", "specular", "Specular"),
    amount("Surface", "clearcoat", "Clearcoat"),
    amount("Surface", "coatRough", "Clearcoat roughness", 0.15, 1, { when: (v) => (v.clearcoat as number) > 0 }),
    amount("Surface", "reflect", "Reflection intensity", 1, 2),
    range("Surface", "opacity", "Opacity", 1, 0.05, 1, 0.01, { format: percent }),
    range("Optical", "ior", "IOR", 1.31, 1, 2.4, 0.01),
    range("Optical", "dispersion", "Dispersion", 0.03, 0, 0.25, 0.002),
    amount("Optical", "transmission", "Transmission"),
    amount("Optical", "refraction", "Refraction strength", 1, 2, { when: (v) => (v.transmission as number) > 0 }),
    amount("Optical", "fresnel", "Fresnel intensity", 1, 3),
    amount("Optical", "thickness", "Thickness"),
    color("Optical", "absorb", "Absorption colour", "#2f8f7f", { when: (v) => (v.thickness as number) > 0 }),
    amount("Effects", "iridescence", "Iridescence"),
    amount("Effects", "variation", "Colour variation"),
    amount("Effects", "sss", "Subsurface light"),
    amount("Effects", "emission", "Emission"),
    amount("Effects", "rim", "Rim light"),
    color("Effects", "rimColor", "Rim colour", "#8fc7ff", { when: (v) => (v.rim as number) > 0 }),
    amount("Effects", "noise", "Surface noise"),
    range("Effects", "noiseScale", "Noise scale", 4, 1, 14, 0.1, { when: (v) => (v.noise as number) > 0 }),
    amount("Effects", "bump", "Bump"),
    range("Effects", "bumpScale", "Bump scale", 9, 2, 30, 0.5, { when: (v) => (v.bump as number) > 0 }),
    amount("Effects", "distortion", "Surface distortion"),
  ].map((p) => [p.id, p]),
);

const COMMON = ["opacity", "emission", "rim", "rimColor", "noise", "noiseScale", "distortion"];
const COAT = ["clearcoat", "coatRough"];
const BUMP = ["bump", "bumpScale"];
const DEPTH = ["thickness", "absorb"];

/* A kind that already has its own slider for something (gloss, frost, brushed roughness) does not get a second one. */
const SETS: Record<MaterialKind, string[]> = {
  glass: ["specular", ...COAT, "reflect", "transmission", "refraction", "fresnel", ...DEPTH, ...BUMP],
  metal: ["metallic", "specular", ...COAT, "reflect", "fresnel", ...BUMP],
  jelly: ["metallic", "roughness", "specular", ...COAT, "transmission", "refraction", "fresnel", ...DEPTH, "iridescence", "sss", ...BUMP],
  fire: ["fresnel"],
  lava: ["metallic", "roughness", "specular", ...COAT, "fresnel", "iridescence", ...BUMP],
  water: ["specular", "reflect", "dispersion", "transmission", "refraction", "fresnel", ...DEPTH, "iridescence", ...BUMP],
  bubble: ["specular", "reflect", "transmission", "fresnel", "variation", ...BUMP],
  hologram: ["fresnel", "iridescence", "variation"],
  plasma: ["fresnel", "variation"],
  plastic: ["metallic", "specular", ...COAT, "transmission", "refraction", "fresnel", "sss", "variation", ...BUMP],
  ice: ["specular", ...COAT, "reflect", "ior", "dispersion", "transmission", "refraction", "fresnel", ...DEPTH, "iridescence", "sss", ...BUMP],
  neon: ["fresnel", "variation"],
  skin: ["metallic", "roughness", "specular", ...COAT, "transmission", "refraction", "fresnel", "iridescence", "sss", ...BUMP],
};

/** The value at which a control changes nothing about this kind. */
function neutral(kind: MaterialKind, param: Parameter): Parameter {
  if (param.id === "transmission") return { ...param, default: CLEAR_KINDS.includes(kind) ? 1 : 0 };
  if (param.id === "metallic") return { ...param, default: kind === "metal" ? 1 : 0 };
  if (param.id === "dispersion") return { ...param, default: kind === "water" ? 0.012 : 0.03 };
  return param;
}

const schemas = new Map<MaterialKind, Parameter[]>();
export function surfaceSchema(kind: MaterialKind): Parameter[] {
  let list = schemas.get(kind);
  if (!list) {
    const wanted = new Set([...SETS[kind], ...COMMON]);
    list = Object.values(ALL).filter((p) => wanted.has(p.id)).map((p) => neutral(kind, p));
    schemas.set(kind, list);
  }
  return list;
}

const byMaterial = new Map<string, Parameter[]>();
/** The same list with a material's own starting values, so "reset" goes back to the material and not to zero. */
export function surfaceParams(material: MaterialDef): Parameter[] {
  let list = byMaterial.get(material.id);
  if (!list) {
    list = surfaceSchema(material.kind).map((p) => (material.surface && p.id in material.surface ? { ...p, default: material.surface[p.id]! } : p));
    byMaterial.set(material.id, list);
  }
  return list;
}

export const cleanSurface = (material: MaterialDef, raw: unknown): ParamValues => cleanOverrides(surfaceParams(material), raw);

/* ── how a shader skin sits on the surface ── */

export const TEXTURE_PARAMS: Parameter[] = [
  range("Texture", "rotate", "Rotation", 0, 0, 360, 1, { unit: "°" }),
  range("Texture", "offsetX", "Offset X", 0, -1, 1, 0.01),
  range("Texture", "offsetY", "Offset Y", 0, -1, 1, 0.01),
  range("Texture", "contrast", "Contrast", 1, 0, 2.5, 0.01, { format: percent }),
  range("Texture", "brightness", "Brightness", 0, -0.5, 0.5, 0.01, { format: percent }),
  range("Texture", "blend", "Triplanar sharpness", 4, 1, 16, 0.5),
];

/** Sharpness only means something where the skin is projected from three sides. */
export const textureParams = (mapping: string): Parameter[] => TEXTURE_PARAMS.filter((p) => p.id !== "blend" || mapping === "wrap");

export const cleanTexture = (raw: unknown): ParamValues => cleanOverrides(TEXTURE_PARAMS, raw);

/* ── compile ── */

const round = (v: number): number => Math.round(v * 10000) / 10000;
const rgb = (hex: string): number[] => [1, 3, 5].map((at) => round(parseInt(hex.slice(at, at + 2), 16) / 255));

/**
 * Null while nothing has been moved off neutral, so an untouched object keeps the small original shader.
 * Otherwise every uniform of the extended one: programs are shared, so none may be left to the previous draw.
 */
export function surfaceUniforms(material: MaterialDef, surface: ParamValues, tex: ParamValues | null): Record<string, number | number[]> | null {
  const values = resolveValues(surfaceParams(material), surface);
  const skin = resolveValues(TEXTURE_PARAMS, tex ?? {});
  const changed = surfaceSchema(material.kind).some((p) => values[p.id] !== p.default) || TEXTURE_PARAMS.some((p) => skin[p.id] !== p.default);
  if (!changed) return null;
  const kind = material.kind;
  const n = (id: string): number => round((values[id] ?? neutral(kind, ALL[id]!).default) as number);
  const hex = (id: string): number[] => rgb((values[id] ?? ALL[id]!.default) as string);
  const turn = ((skin.rotate as number) * Math.PI) / 180;
  return {
    uSurf: [n("metallic"), n("roughness"), n("specular"), n("clearcoat")],
    uSurf2: [n("coatRough"), n("opacity"), n("reflect"), n("fresnel")],
    uOpt: [n("transmission"), n("refraction"), n("thickness"), n("iridescence")],
    uFx: [n("emission"), n("rim"), n("sss"), n("variation")],
    uGrain: [n("noise"), n("noiseScale"), n("bump"), n("bumpScale")],
    uRimCol: hex("rimColor"),
    uAbsorb: hex("absorb"),
    uIor: n("ior"),
    uDisp: n("dispersion"),
    uDistort: n("distortion"),
    uTex: [round(Math.cos(turn)), round(Math.sin(turn)), round(skin.offsetX as number), round(skin.offsetY as number)],
    uGrade: [round(skin.contrast as number), round(skin.brightness as number), round(skin.blend as number)],
  };
}
