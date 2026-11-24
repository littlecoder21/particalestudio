/**
 * Settings model for the Particle Appearance Engine (2D studio).
 *
 * Everything lives under `ParticleSettings.studio.appearance`. The field is optional, so projects
 * saved before this upgrade load with the engine switched off and look exactly like before.
 * Appearance only changes how particles are *drawn*; it never touches positions, shapes, physics
 * or pointer behaviour.
 *
 * Structure upgrade: the `form` and `structure` groups are new and are OFF by default. They let the
 * engine read the silhouette of whatever formation is on screen (library shape, imported SVG,
 * designer shape, generator, circle...) and light / colour / texture it, so one look works on any shape.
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

/* ------------------------------------------------------------------------- structure upgrade */

export const PARTICLE_FORMS = ["Dot", "Strand", "Streak", "Petal", "Ring", "Cross", "Star", "Diamond"] as const;
export type ParticleForm = (typeof PARTICLE_FORMS)[number];

export const FORM_ALIGNS = ["Flow", "Edge", "Velocity", "Random"] as const;
export type FormAlign = (typeof FORM_ALIGNS)[number];

export const INTERIOR_PATTERNS = ["None", "Contours", "Radial Fans", "Lattice", "Hex Mesh", "Veins"] as const;
export type InteriorPattern = (typeof INTERIOR_PATTERNS)[number];

export const RAMP_MODES = ["Off", "Edge to Core", "Axis", "Radial", "Angle", "Noise"] as const;
export type RampMode = (typeof RAMP_MODES)[number];

export const EMISSION_KINDS = ["Wisp", "Dust", "Petal", "Spark"] as const;
export type EmissionKind = (typeof EMISSION_KINDS)[number];

export const FILL_STYLES = ["Jitter", "Square", "Hex", "Polar"] as const;
export type FillStyle = (typeof FILL_STYLES)[number];

export const WAVE_MODES = ["Off", "Sweep", "Radial", "Contour", "Noise"] as const;
export type WaveMode = (typeof WAVE_MODES)[number];

export const REVEAL_MODES = ["Off", "Sweep", "Radial", "Edge In", "Dissolve"] as const;
export type RevealMode = (typeof REVEAL_MODES)[number];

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

/** How the core particles are drawn: round dots (classic), flow-aligned strands, petals, rings... */
export interface AppearanceForm {
  kind: ParticleForm;
  /** 0-1: share of the core particles that use this form (the rest stay dots). */
  share: number;
  /** 0.2-3: length multiplier for strands and streaks. */
  length: number;
  /** 0.3-3 px: line width of strands and streaks. */
  width: number;
  /** 0-1: 0 = straight, 1 = strands follow every bend of the flow field. */
  curl: number;
  /** 0-1: how strongly strands fade towards both ends. */
  taper: number;
  /** 0.15-1: petal width / height. */
  aspect: number;
  /** 0-2: petal flip and form rotation speed. */
  spin: number;
  align: FormAlign;
  /** 0-1: faint soft underlay behind strands. */
  glow: number;
  /** 0.3-3: size multiplier for petals and shaped particles. */
  size: number;
}

export interface StructureEdge {
  /** 0-1: brighter particles along the silhouette edge. */
  glow: number;
  /** 0.03-0.8: width of the edge band as a share of the formation's half thickness. */
  width: number;
  /** "" = keep the particle colour. */
  color: string;
  /** 0-1: how strongly the edge colour replaces the particle colour. */
  colorAmount: number;
  /** 0-1: bright, lacy irregularities along the edge. */
  serration: number;
  /** 0-1: size of those irregularities (0 = fine, 1 = coarse). */
  serrationScale: number;
  /** 0-1: edge particles grow a little. */
  size: number;
}

export interface StructureInterior {
  /** 0-1: dims the inside so the edge stands out (works for any silhouette). */
  dim: number;
  pattern: InteriorPattern;
  /** 0-1: spacing of the pattern. */
  scale: number;
  /** 0-1 */
  strength: number;
  /** 0-360: rotation of lattice patterns. */
  angle: number;
  /** 0-1: how much noise bends the pattern. */
  warp: number;
}

export interface StructureFlow {
  /** Field ingredients (0-1 each). They are blended, never overriding each other. */
  contour: number;
  outward: number;
  curl: number;
  swirl: number;
  radial: number;
  directional: number;
  /** 0-360: direction of the directional ingredient. */
  angle: number;
  /** 0-1: size of the noise features. */
  scale: number;
  /** 0-1: how fast the field evolves. */
  speed: number;
  /** 0-1: fine detail added to the noise. */
  turbulence: number;
  /** 0-1: 0 = the same flow everywhere, 1 = contour flow only near the edge, noise inside. */
  localize: number;
}

export interface StructureRamp {
  mode: RampMode;
  /** 2-6 colours, mapped from 0 to 1. */
  stops: string[];
  /** 0-1: how strongly the ramp replaces the particle colour. */
  blend: number;
  /** -1 to 1 */
  shift: number;
  /** 0.25-3: values above 1 repeat the ramp. */
  scale: number;
  /** 0-1: scrolls the ramp over time. */
  speed: number;
  /** 0-1: random colour jitter per particle. */
  variation: number;
  /** 0-360: direction of the Axis mode. */
  angle: number;
  /** 0.2-1.5: how deep the Edge to Core ramp reaches into the formation. */
  span: number;
}

export interface StructureEmission {
  /** 0-1: share of edge particles that release companions. */
  amount: number;
  kind: EmissionKind;
  /** 0.05-1.5: how far companions travel, as a share of the formation's half thickness. */
  reach: number;
  /** 0-1 */
  speed: number;
  /** 0-1: sideways curl while drifting. */
  curl: number;
  /** 0.3-3 */
  size: number;
  /** 0-1 */
  opacity: number;
  /** 1-3 companions per emitting particle. */
  count: number;
}

export interface StructureFill {
  /** 0-2: extra interior points as a multiple of the particle count (0 = none). */
  amount: number;
  style: FillStyle;
  /** 0.3-3 */
  size: number;
  /** 0-2 */
  brightness: number;
  /** 0-1 */
  twinkle: number;
  /** 0-1: fades the fill out towards the edge. */
  edgeFade: number;
  /** 0-360: rotation of the fill lattice. */
  angle: number;
}

export interface StructureAnim {
  waveMode: WaveMode;
  waveStrength: number;
  waveSpeed: number;
  waveWidth: number;
  /** 1-6 */
  waveCycles: number;
  revealMode: RevealMode;
  /** 0.5-20 s */
  revealTime: number;
  /** 0-20 s */
  revealHold: number;
  /** 0.02-0.8 */
  revealSoft: number;
  /** 0-360: direction of the Sweep modes. */
  angle: number;
}

export interface AppearanceStructure {
  /** Master switch for everything that reads the silhouette. */
  enabled: boolean;
  /** 0-1: resolution of the silhouette analysis. */
  detail: number;
  /** true: the rim and hollow-centre sliders (Formation light) follow the real silhouette instead of a circle. */
  shapeAware: boolean;
  edge: StructureEdge;
  interior: StructureInterior;
  flow: StructureFlow;
  ramp: StructureRamp;
  emission: StructureEmission;
  fill: StructureFill;
  anim: StructureAnim;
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
  form: AppearanceForm;
  structure: AppearanceStructure;
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type AppearancePatch = DeepPartial<AppearanceSettings>;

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
    form: {
      kind: "Dot", share: 1, length: 1, width: 0.9, curl: 0.6, taper: 0.6, aspect: 0.55, spin: 0.6,
      align: "Flow", glow: 0.35, size: 1,
    },
    structure: {
      enabled: false, detail: 0.5, shapeAware: true,
      edge: { glow: 0, width: 0.2, color: "", colorAmount: 0.6, serration: 0, serrationScale: 0.5, size: 0.25 },
      interior: { dim: 0, pattern: "None", scale: 0.5, strength: 0.5, angle: 20, warp: 0.3 },
      flow: {
        contour: 0.8, outward: 0.1, curl: 0.5, swirl: 0, radial: 0, directional: 0, angle: 0,
        scale: 0.5, speed: 0.3, turbulence: 0.4, localize: 0.5,
      },
      ramp: {
        mode: "Off", stops: ["#ffd36b", "#ff7a2f", "#d8244f"], blend: 0.85, shift: 0, scale: 1,
        speed: 0, variation: 0.12, angle: 0, span: 0.8,
      },
      emission: { amount: 0, kind: "Wisp", reach: 0.45, speed: 0.5, curl: 0.5, size: 1, opacity: 0.8, count: 1 },
      fill: { amount: 0, style: "Jitter", size: 1, brightness: 0.8, twinkle: 0.3, edgeFade: 0.5, angle: 20 },
      anim: {
        waveMode: "Off", waveStrength: 0.5, waveSpeed: 0.5, waveWidth: 0.2, waveCycles: 1,
        revealMode: "Off", revealTime: 4, revealHold: 1.5, revealSoft: 0.2, angle: 0,
      },
    },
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
function stops(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback.slice();
  const clean = value.filter((entry): entry is string => typeof entry === "string" && HEX.test(entry)).slice(0, 6);
  return clean.length >= 2 ? clean : fallback.slice();
}

/** Merge unknown (saved / preset) data into a complete, range-checked appearance object. Missing values use `base`. */
export function normalizeAppearance(value: unknown, base: AppearanceSettings = DEFAULT_APPEARANCE): AppearanceSettings {
  const v = obj(value);
  const co = obj(v.core), mx = obj(v.mix), gl = obj(v.glow), dp = obj(v.depth);
  const tr = obj(v.trails), ac = obj(v.accents), lt = obj(v.light), cl = obj(v.color);
  const fm = obj(v.form), st = obj(v.structure);
  const eg = obj(st.edge), it = obj(st.interior), fw = obj(st.flow), rp = obj(st.ramp);
  const em = obj(st.emission), fl = obj(st.fill), an = obj(st.anim);
  const b = base;
  const bs = b.structure;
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
    form: {
      kind: pick(fm.kind, PARTICLE_FORMS, b.form.kind),
      share: num(fm.share, 0, 1, b.form.share),
      length: num(fm.length, 0.2, 3, b.form.length),
      width: num(fm.width, 0.3, 3, b.form.width),
      curl: num(fm.curl, 0, 1, b.form.curl),
      taper: num(fm.taper, 0, 1, b.form.taper),
      aspect: num(fm.aspect, 0.15, 1, b.form.aspect),
      spin: num(fm.spin, 0, 2, b.form.spin),
      align: pick(fm.align, FORM_ALIGNS, b.form.align),
      glow: num(fm.glow, 0, 1, b.form.glow),
      size: num(fm.size, 0.3, 3, b.form.size),
    },
    structure: {
      enabled: bool(st.enabled, bs.enabled),
      detail: num(st.detail, 0, 1, bs.detail),
      shapeAware: bool(st.shapeAware, bs.shapeAware),
      edge: {
        glow: num(eg.glow, 0, 1, bs.edge.glow),
        width: num(eg.width, 0.03, 0.8, bs.edge.width),
        color: hexOrEmpty(eg.color, bs.edge.color),
        colorAmount: num(eg.colorAmount, 0, 1, bs.edge.colorAmount),
        serration: num(eg.serration, 0, 1, bs.edge.serration),
        serrationScale: num(eg.serrationScale, 0, 1, bs.edge.serrationScale),
        size: num(eg.size, 0, 1, bs.edge.size),
      },
      interior: {
        dim: num(it.dim, 0, 1, bs.interior.dim),
        pattern: pick(it.pattern, INTERIOR_PATTERNS, bs.interior.pattern),
        scale: num(it.scale, 0, 1, bs.interior.scale),
        strength: num(it.strength, 0, 1, bs.interior.strength),
        angle: num(it.angle, 0, 360, bs.interior.angle),
        warp: num(it.warp, 0, 1, bs.interior.warp),
      },
      flow: {
        contour: num(fw.contour, 0, 1, bs.flow.contour),
        outward: num(fw.outward, 0, 1, bs.flow.outward),
        curl: num(fw.curl, 0, 1, bs.flow.curl),
        swirl: num(fw.swirl, 0, 1, bs.flow.swirl),
        radial: num(fw.radial, 0, 1, bs.flow.radial),
        directional: num(fw.directional, 0, 1, bs.flow.directional),
        angle: num(fw.angle, 0, 360, bs.flow.angle),
        scale: num(fw.scale, 0, 1, bs.flow.scale),
        speed: num(fw.speed, 0, 1, bs.flow.speed),
        turbulence: num(fw.turbulence, 0, 1, bs.flow.turbulence),
        localize: num(fw.localize, 0, 1, bs.flow.localize),
      },
      ramp: {
        mode: pick(rp.mode, RAMP_MODES, bs.ramp.mode),
        stops: stops(rp.stops, bs.ramp.stops),
        blend: num(rp.blend, 0, 1, bs.ramp.blend),
        shift: num(rp.shift, -1, 1, bs.ramp.shift),
        scale: num(rp.scale, 0.25, 3, bs.ramp.scale),
        speed: num(rp.speed, 0, 1, bs.ramp.speed),
        variation: num(rp.variation, 0, 1, bs.ramp.variation),
        angle: num(rp.angle, 0, 360, bs.ramp.angle),
        span: num(rp.span, 0.2, 1.5, bs.ramp.span),
      },
      emission: {
        amount: num(em.amount, 0, 1, bs.emission.amount),
        kind: pick(em.kind, EMISSION_KINDS, bs.emission.kind),
        reach: num(em.reach, 0.05, 1.5, bs.emission.reach),
        speed: num(em.speed, 0, 1, bs.emission.speed),
        curl: num(em.curl, 0, 1, bs.emission.curl),
        size: num(em.size, 0.3, 3, bs.emission.size),
        opacity: num(em.opacity, 0, 1, bs.emission.opacity),
        count: Math.round(num(em.count, 1, 3, bs.emission.count)),
      },
      fill: {
        amount: num(fl.amount, 0, 2, bs.fill.amount),
        style: pick(fl.style, FILL_STYLES, bs.fill.style),
        size: num(fl.size, 0.3, 3, bs.fill.size),
        brightness: num(fl.brightness, 0, 2, bs.fill.brightness),
        twinkle: num(fl.twinkle, 0, 1, bs.fill.twinkle),
        edgeFade: num(fl.edgeFade, 0, 1, bs.fill.edgeFade),
        angle: num(fl.angle, 0, 360, bs.fill.angle),
      },
      anim: {
        waveMode: pick(an.waveMode, WAVE_MODES, bs.anim.waveMode),
        waveStrength: num(an.waveStrength, 0, 1, bs.anim.waveStrength),
        waveSpeed: num(an.waveSpeed, 0, 2, bs.anim.waveSpeed),
        waveWidth: num(an.waveWidth, 0.04, 0.5, bs.anim.waveWidth),
        waveCycles: num(an.waveCycles, 1, 6, bs.anim.waveCycles),
        revealMode: pick(an.revealMode, REVEAL_MODES, bs.anim.revealMode),
        revealTime: num(an.revealTime, 0.5, 20, bs.anim.revealTime),
        revealHold: num(an.revealHold, 0, 20, bs.anim.revealHold),
        revealSoft: num(an.revealSoft, 0.02, 0.8, bs.anim.revealSoft),
        angle: num(an.angle, 0, 360, bs.anim.angle),
      },
    },
  };
}

/** Deep merge for plain objects. Arrays (colour stops) are replaced, never merged item by item. */
function mergeDeep(base: unknown, patch: unknown): unknown {
  if (Array.isArray(patch)) return patch.slice();
  if (patch && typeof patch === "object" && base && typeof base === "object" && !Array.isArray(base)) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const key of Object.keys(patch as Record<string, unknown>)) {
      const next = (patch as Record<string, unknown>)[key];
      if (next !== undefined) out[key] = mergeDeep(out[key], next);
    }
    return out;
  }
  return patch;
}

/** Apply a partial patch (a preset or one control change) on top of the current settings. */
export function patchAppearance(current: AppearanceSettings | undefined, patch: AppearancePatch | undefined): AppearanceSettings | undefined {
  if (!patch) return current;
  const c = current ?? DEFAULT_APPEARANCE;
  return normalizeAppearance(mergeDeep(c, patch), c);
}
