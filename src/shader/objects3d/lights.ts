/** Lights, environment and ground: one parameter list drives the editor, the stored values and the uniforms. */
import { cleanOverrides, color, range, resolveValues, toggle, type Parameter, type ParamValues } from "./params";

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const level = (group: string, id: string, label: string, value: number, max: number): Parameter =>
  range(group, id, label, value, 0, max, 0.01, { format: percent });
const place = (group: string, id: string, label: string, value: number, lo: number, hi: number, when?: Parameter["when"]): Parameter =>
  range(group, id, label, value, lo, hi, 0.1, { when });
const angle = (group: string, id: string, label: string, value: number, lo: number, hi: number, when?: Parameter["when"]): Parameter =>
  range(group, id, label, value, lo, hi, 1, { unit: "°", when });

const usesPoint = (v: ParamValues): boolean => (v.pointIntensity as number) > 0;
const usesSpot = (v: ParamValues): boolean => (v.spotIntensity as number) > 0;
const usesRim = (v: ParamValues): boolean => (v.rimIntensity as number) > 0;

export const LIGHT_PARAMS: Parameter[] = [
  level("Key light", "keyIntensity", "Intensity", 1, 2.5),
  color("Key light", "keyColor", "Colour", "#ffffff"),
  angle("Key light", "keyAzimuth", "Direction", -37, -180, 180),
  angle("Key light", "keyElevation", "Height", 41, -10, 90),
  level("Key light", "keySoftness", "Softness", 0.3, 1),

  level("Ambient", "ambientIntensity", "Intensity", 1, 3),
  color("Ambient", "ambientColor", "Colour", "#ffffff"),

  level("Point light", "pointIntensity", "Intensity", 0, 3),
  color("Point light", "pointColor", "Colour", "#ffb066", { when: usesPoint }),
  place("Point light", "pointX", "Position X", -2.2, -6, 6, usesPoint),
  place("Point light", "pointY", "Position Y", 1.2, -6, 6, usesPoint),
  place("Point light", "pointZ", "Position Z", 1.8, -3, 6, usesPoint),
  range("Point light", "pointRange", "Reach", 7, 1, 16, 0.1, { when: usesPoint }),

  level("Spot light", "spotIntensity", "Intensity", 0, 3),
  color("Spot light", "spotColor", "Colour", "#7fb8ff", { when: usesSpot }),
  place("Spot light", "spotX", "Position X", 3, -6, 6, usesSpot),
  place("Spot light", "spotY", "Position Y", 3.2, -6, 6, usesSpot),
  place("Spot light", "spotZ", "Position Z", 4, 0.5, 9, usesSpot),
  place("Spot light", "spotAimX", "Aim X", 0, -5, 5, usesSpot),
  place("Spot light", "spotAimY", "Aim Y", 0, -5, 5, usesSpot),
  angle("Spot light", "spotAngle", "Cone", 20, 4, 60, usesSpot),
  range("Spot light", "spotSoftness", "Edge softness", 0.5, 0, 1, 0.01, { format: percent, when: usesSpot }),

  level("Rim light", "rimIntensity", "Intensity", 0, 2),
  color("Rim light", "rimColor", "Colour", "#8fb4ff", { when: usesRim }),
  angle("Rim light", "rimAzimuth", "Direction", 135, -180, 180, usesRim),

  level("Environment", "envIntensity", "Reflection strength", 1, 2.5),
  angle("Environment", "envRotation", "Rotation", 0, -180, 180),

  toggle("Background", "gradient", "Gradient", false, { hint: "Fade the background colour into a second one" }),
  color("Background", "gradientColor", "Top colour", "#35285f", { when: (v) => v.gradient === true }),

  toggle("Ground", "ground", "Ground plane", false, { hint: "A floor that catches soft shadows" }),
  color("Ground", "groundColor", "Floor colour", "#23232f", { when: (v) => v.ground === true }),
  range("Ground", "groundHeight", "Floor height", -2, -2.6, -0.8, 0.05, { when: (v) => v.ground === true }),
  range("Ground", "shadowIntensity", "Shadow strength", 0.6, 0, 1, 0.01, { format: percent, when: (v) => v.ground === true }),
  range("Ground", "shadowSoftness", "Shadow softness", 0.5, 0, 1, 0.01, { format: percent, when: (v) => v.ground === true }),
];

export const LAMP_GROUPS = ["Key light", "Ambient", "Point light", "Spot light", "Rim light"];
export const WORLD_GROUPS = ["Environment", "Background", "Ground"];

export const LIGHT_PRESETS: ReadonlyArray<{ id: string; name: string; values: ParamValues }> = [
  { id: "studio", name: "Studio", values: {} },
  {
    id: "cinematic", name: "Cinematic",
    values: { keyColor: "#ffc890", keyIntensity: 1.35, keyAzimuth: -68, keyElevation: 24, keySoftness: 0.15, ambientColor: "#6f86ff", ambientIntensity: 0.6, rimIntensity: 1.1, rimColor: "#39a9ff", rimAzimuth: 140, envIntensity: 0.75, gradient: true, gradientColor: "#122447" },
  },
  {
    id: "softbox", name: "Softbox",
    values: { keyIntensity: 1.05, keyAzimuth: -15, keyElevation: 58, keySoftness: 1, ambientIntensity: 1.7, envIntensity: 1.3, ground: true, groundColor: "#34343f", shadowIntensity: 0.4, shadowSoftness: 0.9 },
  },
  {
    id: "dramatic", name: "Dramatic",
    values: { keyIntensity: 1.8, keyAzimuth: -92, keyElevation: 18, keySoftness: 0, ambientIntensity: 0.2, envIntensity: 0.4, rimIntensity: 0.9, rimColor: "#ff5a3c", rimAzimuth: 115 },
  },
  {
    id: "product", name: "Product photo",
    values: { keyIntensity: 1.2, keyAzimuth: -35, keyElevation: 56, keySoftness: 0.65, ambientIntensity: 1.3, envIntensity: 1.15, rimIntensity: 0.5, rimColor: "#ffffff", rimAzimuth: 150, gradient: true, gradientColor: "#6b7182", ground: true, groundColor: "#454956", shadowIntensity: 0.7, shadowSoftness: 0.55 },
  },
  {
    id: "minimal", name: "Minimal",
    values: { keyIntensity: 0.8, keyAzimuth: 0, keyElevation: 72, keySoftness: 1, ambientIntensity: 1.55, envIntensity: 0.55 },
  },
];

export const cleanLights = (raw: unknown): ParamValues => cleanOverrides(LIGHT_PARAMS, raw);

/** The preset a scene's lights match exactly, or an empty string after any hand edit. */
export function presetOf(lights: ParamValues): string {
  const now = resolveValues(LIGHT_PARAMS, lights);
  return LIGHT_PRESETS.find((preset) => {
    const want = resolveValues(LIGHT_PARAMS, preset.values);
    return LIGHT_PARAMS.every((p) => now[p.id] === want[p.id]);
  })?.id ?? "";
}

/* ── compile ── */

const round = (v: number): number => Math.round(v * 10000) / 10000;
const rgb = (hex: string, scale = 1): number[] => [1, 3, 5].map((at) => round((parseInt(hex.slice(at, at + 2), 16) / 255) * scale));
const radians = (deg: number): number => (deg * Math.PI) / 180;
const direction = (azimuth: number, elevation: number): number[] => {
  const a = radians(azimuth), e = radians(elevation);
  return [round(Math.sin(a) * Math.cos(e)), round(Math.sin(e)), round(Math.cos(a) * Math.cos(e))];
};

export interface GroundSettings {
  y: number;
  color: number[];
  intensity: number;
  softness: number;
  /** towards the key light, for throwing the shadows */
  light: number[];
}

export interface CompiledLights {
  /** uniforms of the lit material shader, or null while the lights are untouched */
  light: Record<string, number | number[]> | null;
  gradient: number[] | null;
  ground: GroundSettings | null;
}

export function compileLights(overrides: ParamValues): CompiledLights {
  const v = resolveValues(LIGHT_PARAMS, overrides);
  const n = (id: string): number => v[id] as number;
  const hex = (id: string, scale?: number): number[] => rgb(v[id] as string, scale);
  const lit = LIGHT_PARAMS.some((p) => !WORLD_ONLY.has(p.group) && v[p.id] !== p.default);
  const outer = radians(n("spotAngle"));
  return {
    light: lit
      ? {
          uKeyDir: direction(n("keyAzimuth"), n("keyElevation")),
          uKey: [...hex("keyColor", n("keyIntensity")), round(n("keySoftness"))],
          uAmb: hex("ambientColor", n("ambientIntensity")),
          uPoint: [n("pointX"), n("pointY"), n("pointZ"), n("pointRange")],
          uPointCol: hex("pointColor", n("pointIntensity")),
          uSpot: [n("spotX"), n("spotY"), n("spotZ"), round(Math.cos(outer))],
          uSpotAim: [n("spotAimX"), n("spotAimY"), 0],
          uSpotCol: [...hex("spotColor", n("spotIntensity")), round(Math.cos(outer * (1 - 0.8 * n("spotSoftness") - 0.02)))],
          uRimLight: hex("rimColor", n("rimIntensity")),
          uRimDir: direction(n("rimAzimuth"), 15),
          uEnv: [round(n("envIntensity")), round(Math.cos(radians(n("envRotation")))), round(Math.sin(radians(n("envRotation"))))],
        }
      : null,
    gradient: v.gradient === true ? hex("gradientColor") : null,
    ground: v.ground === true
      ? { y: round(n("groundHeight")), color: hex("groundColor"), intensity: round(n("shadowIntensity")), softness: round(n("shadowSoftness")), light: direction(n("keyAzimuth"), Math.max(18, n("keyElevation"))) }
      : null,
  };
}

const WORLD_ONLY = new Set(["Background", "Ground"]);
