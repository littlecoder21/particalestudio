/**
 * Settings model for the Particle Appearance Engine (2D studio).
 *
 * Everything lives under `ParticleSettings.studio.appearance`. The field is optional, so projects
 * saved before this upgrade load with the engine switched off and look exactly like before.
 * Appearance only changes how particles are *drawn*; it never touches positions, shapes, physics
 * or pointer behaviour.
 */

export const PARTICLE_STYLES = [
  "Fine Dust", "Luminous", "Atmospheric", "Spark", "Starfield", "Energy", "Soft",
] as const;
export type ParticleStyle = (typeof PARTICLE_STYLES)[number];

export const CORE_PROFILES = ["Auto", "Hard Point", "Soft Point", "Tiny Disc", "Light Point", "Micro Dot"] as const;
export type CoreProfile = (typeof CORE_PROFILES)[number];

export const GLOW_FALLOFFS = ["Linear", "Smooth", "Exponential", "Gaussian"] as const;
export type GlowFalloff = (typeof GLOW_FALLOFFS)[number];

export const DISTRIBUTIONS = [
  "Uniform", "Natural", "Gaussian", "Clustered", "Sparse", "Dense", "Balanced", "Layered",
] as const;
export type DistributionMode = (typeof DISTRIBUTIONS)[number];

export const QUALITY_LEVELS = ["High", "Balanced", "Performance"] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export const COLOR_RESPONSES = ["Original", "Tint", "White", "Ice"] as const;
export type ColorResponse = (typeof COLOR_RESPONSES)[number];

export const TRAIL_BLENDS = ["Add", "Normal"] as const;
export type TrailBlend = (typeof TRAIL_BLENDS)[number];

export interface AppearanceCore {
  /** "Auto" follows the particle style. */
  profile: CoreProfile;
  /** 0.2-3: multiplier on the particle size set in Look. */
  size: number;
  /** 0-1: how much sizes differ between particles. */
  sizeVariation: number;
  /** 0-2 */
  brightness: number;
  /** 0-1 */
  opacity: number;
  /** 0-1: 1 = crisp disc, 0 = soft point. */
  sharpness: number;
  brightnessVariation: number;
  opacityVariation: number;
  /** 0.3-1.5: scale applied to sub-pixel particles only. */
  microScale: number;
}

export interface AppearanceMix {
  /** Percentages of the particle population; they are normalised, so they do not have to add up to 100. */
  core: number;
  glow: number;
  atmospheric: number;
  spark: number;
}

export interface AppearanceGlow {
  enabled: boolean;
  /** 0-2 */
  intensity: number;
  /** 0.5-8: glow radius as a multiple of the core radius. */
  radius: number;
  /** 0-1 */
  softness: number;
  /** 0-1: faint outer halo around the brightest glowing particles. */
  halo: number;
  falloff: GlowFalloff;
  /** 0-1: share of ordinary particles that get a glow. */
  probability: number;
  /** 0-1: particles dimmer than this never glow. */
  threshold: number;
  /** 0-1: how much glow radius differs between particles. */
  variation: number;
  /** "" = use the particle colour. */
  color: string;
  /** 0-1: fast particles are more likely to glow. */
  velocity: number;
}

export interface AppearanceDepth {
  enabled: boolean;
  /** 0-1: overall strength of the depth cues. */
  amount: number;
  /** 0-1: 0 = most particles far away, 0.5 = balanced, 1 = most particles near. */
  layers: number;
  perspective: number;
  parallax: number;
  opacity: number;
  brightness: number;
  /** 0-1: slow idle drift that grows with depth (render only). */
  drift: number;
}

export interface AppearanceTrails {
  enabled: boolean;
  length: number;
  opacity: number;
  /** 0-1: how strongly the tail fades out. */
  fade: number;
  /** 0.3-3 px */
  width: number;
  /** true: trail length follows speed. */
  velocity: boolean;
  intensity: number;
  softness: number;
  blend: TrailBlend;
  /** "" = use the particle colour. */
  color: string;
}

export interface AppearanceAccents {
  glints: number;
  flicker: number;
  pulse: number;
  pointerGlints: number;
}

export interface AppearanceLight {
  /** 0-1: brighter particles towards the edge of the formation (sphere rims, silhouettes). */
  rim: number;
  /** 0-1: dims the inside of the formation so the rim stands out. */
  hollow: number;
  /** 0-1: a soft highlight that slowly sweeps across the formation. */
  sheen: number;
  sheenAngle: number;
  sheenSpeed: number;
  sheenWidth: number;
}

export interface AppearanceColor {
  mode: ColorResponse;
  /** Used by the "Tint" mode. */
  tint: string;
  /** 0.3-2 */
  intensity: number;
  /** 0-1: subtle per-particle hue variation. */
  hue: number;
  /** 0-1: far particles drift towards the tint colour. */
  depthTint: number;
  /** 0-1: fast particles get brighter and whiter. */
  velocity: number;
}

export interface AppearanceSettings {
  /** Master switch. When false particles are drawn exactly as before. */
  enabled: boolean;
  style: ParticleStyle;
  quality: QualityLevel;
  /** Gently trims glow when the frame rate drops (never changes the formation). */
  adaptive: boolean;
  /** 0-999: seed for the stable per-particle variation. */
  seed: number;
  core: AppearanceCore;
  distribution: DistributionMode;
  mix: AppearanceMix;
  glow: AppearanceGlow;
  depth: AppearanceDepth;
  trails: AppearanceTrails;
  accents: AppearanceAccents;
  light: AppearanceLight;
  color: AppearanceColor;
}

export type AppearancePatch = Partial<Omit<AppearanceSettings, "core" | "mix" | "glow" | "depth" | "trails" | "accents" | "light" | "color">> & {
  core?: Partial<AppearanceCore>;
  mix?: Partial<AppearanceMix>;
  glow?: Partial<AppearanceGlow>;
  depth?: Partial<AppearanceDepth>;
  trails?: Partial<AppearanceTrails>;
  accents?: Partial<AppearanceAccents>;
  light?: Partial<AppearanceLight>;
  color?: Partial<AppearanceColor>;
};

export function defaultAppearance(): AppearanceSettings {
  return {
    enabled: false,
    style: "Luminous",
    quality: "Balanced",
    adaptive: true,
    seed: 7,
    core: {
      profile: "Auto", size: 1, sizeVariation: 0.6, brightness: 1, opacity: 1, sharpness: 0.8,
      brightnessVariation: 0.5, opacityVariation: 0.4, microScale: 1,
    },
    distribution: "Natural",
    mix: { core: 78, glow: 12, atmospheric: 8, spark: 2 },
    glow: {
      enabled: true, intensity: 1, radius: 3.2, softness: 0.5, halo: 0.25, falloff: "Smooth",
      probability: 0.35, threshold: 0.2, variation: 0.4, color: "", velocity: 0.3,
    },
    depth: { enabled: true, amount: 0.45, layers: 0.45, perspective: 0.5, parallax: 0.35, opacity: 0.55, brightness: 0.5, drift: 0.25 },
    trails: { enabled: false, length: 0.4, opacity: 0.5, fade: 0.6, width: 0.9, velocity: true, intensity: 1, softness: 0.4, blend: "Add", color: "" },
    accents: { glints: 0.25, flicker: 0.2, pulse: 0.15, pointerGlints: 0.3 },
    light: { rim: 0, hollow: 0, sheen: 0, sheenAngle: 35, sheenSpeed: 0.5, sheenWidth: 0.22 },
    color: { mode: "Original", tint: "#bfe8ff", intensity: 1, hue: 0.15, depthTint: 0.2, velocity: 0.25 },
  };
}

export const DEFAULT_APPEARANCE: AppearanceSettings = Object.freeze(defaultAppearance()) as AppearanceSettings;

const HEX = /^#[\da-f]{6}$/i;

function num(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}
function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}
function hex(value: unknown, fallback: string): string {
  return typeof value === "string" && HEX.test(value) ? value : fallback;
}
function hexOrEmpty(value: unknown, fallback: string): string {
  return value === "" ? "" : hex(value, fallback);
}
function pick<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === "string" && (options as readonly string[]).includes(value) ? (value as T) : fallback;
}
function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** Merge unknown (saved / preset) data into a complete, range-checked appearance object. Missing values use `base`. */
export function normalizeAppearance(value: unknown, base: AppearanceSettings = DEFAULT_APPEARANCE): AppearanceSettings {
  const v = obj(value);
  const co = obj(v.core), mx = obj(v.mix), gl = obj(v.glow), dp = obj(v.depth);
  const tr = obj(v.trails), ac = obj(v.accents), lt = obj(v.light), cl = obj(v.color);
  const b = base;
  return {
    enabled: bool(v.enabled, b.enabled),
    style: pick(v.style, PARTICLE_STYLES, b.style),
    quality: pick(v.quality, QUALITY_LEVELS, b.quality),
    adaptive: bool(v.adaptive, b.adaptive),
    seed: Math.round(num(v.seed, 0, 999, b.seed)),
    core: {
      profile: pick(co.profile, CORE_PROFILES, b.core.profile),
      size: num(co.size, 0.2, 3, b.core.size),
      sizeVariation: num(co.sizeVariation, 0, 1, b.core.sizeVariation),
      brightness: num(co.brightness, 0, 2, b.core.brightness),
      opacity: num(co.opacity, 0, 1, b.core.opacity),
      sharpness: num(co.sharpness, 0, 1, b.core.sharpness),
      brightnessVariation: num(co.brightnessVariation, 0, 1, b.core.brightnessVariation),
      opacityVariation: num(co.opacityVariation, 0, 1, b.core.opacityVariation),
      microScale: num(co.microScale, 0.3, 1.5, b.core.microScale),
    },
    distribution: pick(v.distribution, DISTRIBUTIONS, b.distribution),
    mix: {
      core: num(mx.core, 0, 100, b.mix.core),
      glow: num(mx.glow, 0, 100, b.mix.glow),
      atmospheric: num(mx.atmospheric, 0, 100, b.mix.atmospheric),
      spark: num(mx.spark, 0, 100, b.mix.spark),
    },
    glow: {
      enabled: bool(gl.enabled, b.glow.enabled),
      intensity: num(gl.intensity, 0, 2, b.glow.intensity),
      radius: num(gl.radius, 0.5, 8, b.glow.radius),
      softness: num(gl.softness, 0, 1, b.glow.softness),
      halo: num(gl.halo, 0, 1, b.glow.halo),
      falloff: pick(gl.falloff, GLOW_FALLOFFS, b.glow.falloff),
      probability: num(gl.probability, 0, 1, b.glow.probability),
      threshold: num(gl.threshold, 0, 1, b.glow.threshold),
      variation: num(gl.variation, 0, 1, b.glow.variation),
      color: hexOrEmpty(gl.color, b.glow.color),
      velocity: num(gl.velocity, 0, 1, b.glow.velocity),
    },
    depth: {
      enabled: bool(dp.enabled, b.depth.enabled),
      amount: num(dp.amount, 0, 1, b.depth.amount),
      layers: num(dp.layers, 0, 1, b.depth.layers),
      perspective: num(dp.perspective, 0, 1, b.depth.perspective),
      parallax: num(dp.parallax, 0, 1, b.depth.parallax),
      opacity: num(dp.opacity, 0, 1, b.depth.opacity),
      brightness: num(dp.brightness, 0, 1, b.depth.brightness),
      drift: num(dp.drift, 0, 1, b.depth.drift),
    },
    trails: {
      enabled: bool(tr.enabled, b.trails.enabled),
      length: num(tr.length, 0, 1, b.trails.length),
      opacity: num(tr.opacity, 0, 1, b.trails.opacity),
      fade: num(tr.fade, 0, 1, b.trails.fade),
      width: num(tr.width, 0.3, 3, b.trails.width),
      velocity: bool(tr.velocity, b.trails.velocity),
      intensity: num(tr.intensity, 0, 2, b.trails.intensity),
      softness: num(tr.softness, 0, 1, b.trails.softness),
      blend: pick(tr.blend, TRAIL_BLENDS, b.trails.blend),
      color: hexOrEmpty(tr.color, b.trails.color),
    },
    accents: {
      glints: num(ac.glints, 0, 1, b.accents.glints),
      flicker: num(ac.flicker, 0, 1, b.accents.flicker),
      pulse: num(ac.pulse, 0, 1, b.accents.pulse),
      pointerGlints: num(ac.pointerGlints, 0, 1, b.accents.pointerGlints),
    },
    light: {
      rim: num(lt.rim, 0, 1, b.light.rim),
      hollow: num(lt.hollow, 0, 1, b.light.hollow),
      sheen: num(lt.sheen, 0, 1, b.light.sheen),
      sheenAngle: num(lt.sheenAngle, 0, 360, b.light.sheenAngle),
      sheenSpeed: num(lt.sheenSpeed, 0, 2, b.light.sheenSpeed),
      sheenWidth: num(lt.sheenWidth, 0.05, 0.6, b.light.sheenWidth),
    },
    color: {
      mode: pick(cl.mode, COLOR_RESPONSES, b.color.mode),
      tint: hex(cl.tint, b.color.tint),
      intensity: num(cl.intensity, 0.3, 2, b.color.intensity),
      hue: num(cl.hue, 0, 1, b.color.hue),
      depthTint: num(cl.depthTint, 0, 1, b.color.depthTint),
      velocity: num(cl.velocity, 0, 1, b.color.velocity),
    },
  };
}

/** Apply a partial patch (a preset or one control change) on top of the current settings. */
export function patchAppearance(current: AppearanceSettings | undefined, patch: AppearancePatch | undefined): AppearanceSettings | undefined {
  if (!patch) return current;
  const c = current ?? DEFAULT_APPEARANCE;
  return normalizeAppearance(
    {
      ...c,
      ...patch,
      core: { ...c.core, ...patch.core },
      mix: { ...c.mix, ...patch.mix },
      glow: { ...c.glow, ...patch.glow },
      depth: { ...c.depth, ...patch.depth },
      trails: { ...c.trails, ...patch.trails },
      accents: { ...c.accents, ...patch.accents },
      light: { ...c.light, ...patch.light },
      color: { ...c.color, ...patch.color },
    },
    c,
  );
}
