/**
 * Image Particle Studio — project model.
 *
 * Everything here is plain JSON (no classes, no typed arrays) so a project can be saved, diffed, undone and
 * exported verbatim. Particle buffers, GPU state and UI state live elsewhere and are never part of the project.
 */
import type { EasingName } from "../animation/easing";

export type Vec3 = [number, number, number];
export type StudioMode = "2d" | "3d";
export type QualityPreset = "low" | "medium" | "high" | "ultra" | "custom";

/* ───────────────────────────── assets ───────────────────────────── */

export type AssetKind = "image" | "text" | "shape";
export type ShapeKind = "circle" | "ring" | "heart" | "star" | "spiral" | "grid" | "triangle" | "burst";

export interface AssetSpec {
  text?: { value: string; font: string; weight: number };
  shape?: { kind: ShapeKind };
}

/** A source bitmap. The data URL is the analysis-resolution bitmap, so the editor and every export sample identical pixels. */
export interface ImageAsset {
  id: string;
  name: string;
  kind: AssetKind;
  width: number;
  height: number;
  /** JPEG (opaque photos) or PNG (anything with transparency) data URL. */
  dataUrl: string;
  /** Optional imported depth map (grayscale, white = near). */
  depthUrl?: string;
  spec?: AssetSpec;
}

/* ───────────────────────────── sampling ───────────────────────────── */

export const PLACEMENTS = ["uniform", "random", "poisson", "organic"] as const;
export type Placement = (typeof PLACEMENTS)[number];
export const IMPORTANCE_SOURCES = ["adaptive", "edge", "brightness", "color", "detail"] as const;
export type ImportanceSource = (typeof IMPORTANCE_SOURCES)[number];

export type BackgroundMode = "none" | "alpha" | "border" | "dark" | "light";

export interface SamplingConfig {
  /** Target number of particles for this layer. */
  count: number;
  /** Longest side, in pixels, of the bitmap that is analysed (more = finer detail, slower). */
  resolution: number;
  seed: number;
  /** Relative weight of each placement strategy; they are mixed in proportion. */
  placement: Record<Placement, number>;
  /** Relative weight of each importance source; they are summed into one density map. */
  importance: Record<ImportanceSource, number> & { base: number };
  /** Poisson-disk spacing multiplier (1 = automatic). */
  spacing: number;
  edgeDensity: number;
  detailPreservation: number;
  /** Gamma on the final density map (1 = linear). */
  densityDistribution: number;
  /** Sub-pixel jitter and organic irregularity, 0..1. */
  randomness: number;
  /** 1 = particle keeps the exact source colour, 0 = luminance only. */
  colorPreservation: number;
  brightnessSensitivity: number;
  contrastSensitivity: number;
  invertBrightness: boolean;
  minSize: number;
  maxSize: number;
  background: { mode: BackgroundMode; threshold: number; feather: number };
  alphaThreshold: number;
  /** Number of colour regions used for particle groups. */
  regions: number;
}

/* ───────────────────────────── depth ───────────────────────────── */

export const DEPTH_METHODS = ["flat", "depthmap", "brightness", "color", "noise", "auto", "volume"] as const;
export type DepthMethod = (typeof DEPTH_METHODS)[number];

export interface DepthConfig {
  method: DepthMethod;
  /** Live (GPU) controls. */
  strength: number;
  invert: boolean;
  offset: number;
  rangeMin: number;
  rangeMax: number;
  thickness: number;
  falloff: number;
  distortion: number;
  /** Baked into the depth map when the layer is sampled. */
  smoothing: number;
  noise: number;
  noiseScale: number;
  /** Depth map resolution as a fraction of the analysis resolution. */
  resolution: number;
}

/* ───────────────────────────── appearance ───────────────────────────── */

export const SHAPES = ["circle", "dust", "point", "square", "rect", "diamond", "cross", "star", "custom", "procedural"] as const;
export type ParticleShape = (typeof SHAPES)[number];
export const COLOR_MODES = ["original", "mono", "palette", "gradient", "random", "brightness", "depth", "position", "quantize"] as const;
export type ColorMode = (typeof COLOR_MODES)[number];
export type BlendMode = "alpha" | "additive";

export interface Appearance {
  shape: ParticleShape;
  /** Data URL of a user supplied glyph, used when shape = "custom". */
  customShapeUrl: string;
  size: number;
  sizeVariation: number;
  minPx: number;
  maxPx: number;
  aspect: number;
  rotation: number;
  spin: number;
  opacity: number;
  brightness: number;
  contrast: number;
  saturation: number;
  hueShift: number;
  colorMode: ColorMode;
  palette: string[];
  mono: string;
  colorVariation: number;
  quantizeLevels: number;
  colorBlend: number;
  glow: number;
  glowRadius: number;
  softness: number;
  sharpness: number;
  blend: BlendMode;
  motionBlur: number;
  /** Animated colour: cycles hue / palette phase. */
  colorAnimSpeed: number;
  colorAnimAmount: number;
}

/** Small, independent particle motion layered over a fully formed image. */
export interface MicroMotion {
  amount: number;
  speed: number;
  scale: number;
  floating: number;
  oscillation: number;
  drift: number;
  random: number;
  noise: number;
  depthMovement: number;
  breathing: number;
}

/* ───────────────────────────── formation ───────────────────────────── */

export const FORMATION_MODES = ["assemble", "spiral", "flow", "converge", "explode", "expand", "compress", "directional", "dissolve"] as const;
export type FormationMode = (typeof FORMATION_MODES)[number];
export const STAGGER_BY = ["random", "x", "y", "radial", "luma", "depth", "group", "edge"] as const;
export type StaggerBy = (typeof STAGGER_BY)[number];
export const SCATTER_SHAPES = ["sphere", "box", "plane", "disc", "shell"] as const;
export type ScatterShape = (typeof SCATTER_SHAPES)[number];

export interface Formation {
  mode: FormationMode;
  /** 0 = fully dispersed, 1 = image fully formed. Animatable. */
  progress: number;
  easing: EasingName;
  stagger: number;
  staggerBy: StaggerBy;
  /** Distance particles travel from the formed image. */
  strength: number;
  randomness: number;
  direction: Vec3;
  turns: number;
  start: Vec3;
  scatterShape: ScatterShape;
  groupCount: number;
  /** Fade particles out while they are dispersed (dissolve). */
  fade: number;
  /** Spring that pulls particles to their target; lower = more floaty. */
  stiffness: number;
  damping: number;
}

/* ───────────────────────────── deformation ───────────────────────────── */

export const DEFORMER_TYPES = [
  "waveH", "waveV", "waveCircular", "radial", "ripple", "twist", "pinch", "expand", "compress", "bend", "curve",
  "noise", "turbulence", "directional", "local", "flow",
  "xyz", "wave3d", "twist3d", "bend3d", "fold", "expand3d", "compress3d", "radial3d", "spherical", "vortex", "noise3d", "volumetric", "force3d", "multipoint",
] as const;
export type DeformerType = (typeof DEFORMER_TYPES)[number];

export interface Deformer {
  id: string;
  type: DeformerType;
  enabled: boolean;
  strength: number;
  frequency: number;
  amplitude: number;
  speed: number;
  direction: Vec3;
  radius: number;
  falloff: number;
  offset: Vec3;
  phase: number;
  scale: number;
  distortion: number;
  iterations: number;
}

/* ───────────────────────────── physics ───────────────────────────── */

export const FORCE_TYPES = [
  "gravity", "wind", "attraction", "repulsion", "magnetic", "vortex", "directional", "turbulence", "noise", "radial", "explosive", "flow",
  "floor", "sphere",
] as const;
export type ForceType = (typeof FORCE_TYPES)[number];

export interface ForceField {
  id: string;
  type: ForceType;
  enabled: boolean;
  position: Vec3;
  direction: Vec3;
  radius: number;
  strength: number;
  falloff: number;
  speed: number;
  influence: number;
  /** Animation of the field itself. */
  animAmount: number;
  animSpeed: number;
  animPhase: number;
  scale: number;
}

export interface PhysicsConfig {
  enabled: boolean;
  drag: number;
  friction: number;
  damping: number;
  maxSpeed: number;
  restitution: number;
  substeps: number;
}

export const INTERACTION_MODES = ["attract", "repel", "push", "pull", "scatter", "swirl", "magnetic", "ripple", "distort", "explode", "reconstruct", "local"] as const;
export type InteractionMode = (typeof INTERACTION_MODES)[number];

export interface InteractionConfig {
  enabled: boolean;
  mode: InteractionMode;
  radius: number;
  strength: number;
  falloff: number;
  speed: number;
  influence: number;
  /** Multiplies the formation spring after the pointer leaves, so the image recovers faster. */
  recovery: number;
  maxPointers: number;
  /** A tap/click fires a one-shot burst. */
  burst: boolean;
}

/* ───────────────────────────── scene ───────────────────────────── */

export interface CameraConfig {
  projection: "perspective" | "orthographic";
  fov: number;
  distance: number;
  yaw: number;
  pitch: number;
  target: Vec3;
  near: number;
  far: number;
  autoRotate: number;
}

export interface LightConfig {
  enabled: boolean;
  ambient: number;
  intensity: number;
  color: string;
  azimuth: number;
  elevation: number;
  specular: number;
  rim: number;
  /** How strongly lighting modulates particle colour and brightness. */
  influence: number;
}

/** Which part of the picture an effect takes particles from. Image coordinates: u right, v down (v = 0 is the top). */
export const AREA_SHAPES = ["all", "side", "circle", "paint"] as const;
export type AreaShape = (typeof AREA_SHAPES)[number];
/** Resolution of the painted mask (a square grid stretched over the picture). */
export const AREA_GRID = 96;

export interface AreaMask {
  shape: AreaShape;
  /** side: which side of the picture the area is on, radians (0 = right, π/2 = top). */
  angle: number;
  /** side: how far the area reaches into the picture, 0..1. */
  coverage: number;
  /** circle: centre in image coordinates. */
  x: number;
  y: number;
  /** circle: radius as a share of the image height. */
  radius: number;
  softness: number;
  invert: boolean;
  /** paint: base64 of AREA_GRID² bytes (0 = off, 255 = fully on); empty = nothing painted yet. */
  paint: string;
}

/** How animated dispersion moves: an endless flow, periodic gusts that peel inward, or a slow dissolve-and-reform. */
export const DISPERSE_STYLES = ["flow", "gust", "breathe"] as const;
export type DisperseStyle = (typeof DISPERSE_STYLES)[number];

export interface DispersionConfig {
  amount: number;
  /** Direction of the dispersion in the image plane, radians. */
  angle: number;
  spread: number;
  /** Fraction of the image (along the dispersion axis) that stays intact. */
  start: number;
  edgeBias: number;
  noise: number;
  fade: number;
  distance: number;
  /** Off: the classic still break-up. On: the dispersing particles travel, vanish and are reborn on the picture, forever. */
  animate: boolean;
  style: DisperseStyle;
  /** flow / gust: particles stream back into the picture instead of away from it. */
  gather: boolean;
  /** Seconds for one journey (flow) or one gust / breath. */
  cycle: number;
  /** gust / breathe: share of the cycle the front needs to cross the picture. */
  wave: number;
  /** Seconds the picture stays clean, then the build-up time. */
  delay: number;
  ramp: number;
  /** When not "all", this replaces the directional "fraction intact" gate. */
  area: AreaMask;
}

export interface EnvironmentConfig {
  ambientCount: number;
  ambientSize: number;
  ambientOpacity: number;
  ambientSpread: number;
  ambientDrift: number;
  backgroundCount: number;
  backgroundOpacity: number;
  streamCount: number;
  streamSpeed: number;
  streamAngle: number;
  streamLength: number;
  dispersion: DispersionConfig;
  movementIntensity: number;
  haze: number;
  hazeColor: string;
  grain: number;
  fog: number;
  fogColor: string;
  scattering: number;
  bloom: number;
  bloomThreshold: number;
  bloomRadius: number;
  blur: number;
  trails: number;
  vignette: number;
}

export interface BackgroundConfig {
  mode: "solid" | "gradient" | "transparent";
  color: string;
  color2: string;
}

export interface RenderConfig {
  quality: QualityPreset;
  particleCap: number;
  renderScale: number;
  adaptive: boolean;
  targetFps: number;
  postFx: boolean;
}

/* ───────────────────────────── animation ───────────────────────────── */

export interface Keyframe { t: number; v: number; ease: EasingName }
export interface Track { id: string; path: string; enabled: boolean; keys: Keyframe[] }
export type LoopMode = "none" | "loop" | "pingpong";
export type BlendKind = "override" | "additive";

export interface AnimLayer {
  id: string;
  name: string;
  enabled: boolean;
  weight: number;
  blend: BlendKind;
  /** Seconds the layer waits before it starts. */
  delay: number;
  speed: number;
  loop: LoopMode;
  /** Number of extra repeats when loop = "loop"/"pingpong" (0 = endless). */
  repeat: number;
  reverse: boolean;
  duration: number;
  tracks: Track[];
}

export const TRIGGER_EVENTS = ["load", "pointerdown", "pointerup", "pointerenter", "pointerleave"] as const;
export type TriggerEvent = (typeof TRIGGER_EVENTS)[number];
export const TRIGGER_ACTIONS = ["play", "pause", "toggle", "restart", "reverse", "playLayer", "stopLayer"] as const;
export type TriggerAction = (typeof TRIGGER_ACTIONS)[number];
export interface Trigger { id: string; event: TriggerEvent; action: TriggerAction; layerId: string }

export interface TimelineConfig {
  duration: number;
  speed: number;
  loop: LoopMode;
  autoplay: boolean;
  layers: AnimLayer[];
  triggers: Trigger[];
}

/* ───────────────────────────── emitter ───────────────────────────── */

/** How emission is timed: a steady stream, periodic bursts, a front that sweeps across the image, or rings that expand from its centre. */
export const EMIT_STYLES = ["stream", "burst", "sweep", "ripple", "peel"] as const;
export type EmitStyle = (typeof EMIT_STYLES)[number];
/** Where particles head: one direction (angle), away from the image centre, or along the outward normal of the silhouette. */
export const EMIT_DIRECTIONS = ["angle", "radial", "edges"] as const;
export type EmitDirection = (typeof EMIT_DIRECTIONS)[number];
/** Which image particles act as launch points. */
export const EMIT_SOURCES = ["edge", "all", "bright", "dark"] as const;
export type EmitSource = (typeof EMIT_SOURCES)[number];
export const EMIT_BLENDS = ["layer", "additive"] as const;
export type EmitBlend = (typeof EMIT_BLENDS)[number];

/**
 * A stateless particle emitter that leaves the formed image untouched. A fixed pool of launch points (picked from the image
 * particles) is replayed forever by the vertex shader: every pool particle is born, flies along its path, fades and is reborn,
 * and its position is a closed-form function of time, so there is no simulation, no CPU work per frame, and scrubbing is exact.
 */
export interface Emitter {
  enabled: boolean;
  style: EmitStyle;
  /** Seconds a particle lives. */
  life: number;
  lifeVariation: number;
  /** Seconds between emissions of the same particle (burst, sweep and ripple styles; a stream is continuous). */
  period: number;
  /** Share of the period the sweep / ripple front needs to cross the image. */
  wave: number;
  /** Seconds before the first particle is born (the image starts clean). */
  delay: number;
  /** Seconds over which the emission grows from nothing to its full density. */
  ramp: number;
  /** Start with the stream already established (ignores delay and ramp). */
  prewarm: boolean;
  /** Live emission level, 0..1. Animatable. */
  intensity: number;
  /** Number of emitted particles alive in steady state (pool size). */
  count: number;
  source: EmitSource;
  /** How strongly launch points concentrate on the side that faces the direction of flight. */
  facing: number;
  /** Scatter of the birth position around its launch point, in world units. */
  jitter: number;
  direction: EmitDirection;
  /** Direction of flight in the image plane, radians (0 = right, π/2 = up). */
  angle: number;
  /** Tilt out of the image plane, radians (towards the camera is positive). */
  elevation: number;
  /** Half-angle of the cone around the direction, radians (π = every direction). */
  spread: number;
  /** Fly backwards in time: particles are born far away and flow into the image. */
  reverse: boolean;
  /** Distance a particle covers over its life, in world units (the image is 2 tall). */
  reach: number;
  speedVariation: number;
  /** > 0 decelerates (fast start, soft stop), < 0 accelerates. */
  drag: number;
  /** Constant drift, world units per second. */
  wind: Vec3;
  /** Downward acceleration (negative rises). */
  gravity: number;
  turbulence: number;
  turbulenceScale: number;
  /** Radians the stream turns around the image centre over a particle's life (a vortex). */
  swirl: number;
  /** Size relative to the image particles. */
  size: number;
  sizeStart: number;
  sizeEnd: number;
  sizeVariation: number;
  opacity: number;
  /** Fraction of life spent fading in / out. */
  fadeIn: number;
  fadeOut: number;
  /** Stretch along the direction of flight. */
  streak: number;
  twinkle: number;
  tint: string;
  /** How far the colour has moved to the tint by the end of life. */
  tintAmount: number;
  blend: EmitBlend;
  /** Which part of the picture launches particles. */
  area: AreaMask;
}

/* ───────────────────────────── morph ───────────────────────────── */

export const MORPH_MAPPINGS = ["nearest", "spatial", "color", "feature", "random"] as const;
export type MorphMapping = (typeof MORPH_MAPPINGS)[number];
export const MORPH_PATHS = ["direct", "arc", "swirl", "burst"] as const;
export type MorphPath = (typeof MORPH_PATHS)[number];

export interface MorphConfig {
  mapping: MorphMapping;
  path: MorphPath;
  /** 0..assets-1; the fractional part blends between neighbouring assets. Animatable. */
  position: number;
  artistic: number;
  colorFollow: number;
}

/* ───────────────────────────── layers & project ───────────────────────────── */

export interface LayerTransform { x: number; y: number; z: number; scale: number; rotation: number; flipX: boolean; flipY: boolean }

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  group: string;
  /** Asset ids. More than one makes a morph chain on this layer. */
  assets: string[];
  transform: LayerTransform;
  sampling: SamplingConfig;
  depth: DepthConfig;
  appearance: Appearance;
  motion: MicroMotion;
  formation: Formation;
  deformers: Deformer[];
  morph: MorphConfig;
  emitter: Emitter;
}

export interface ImageProject {
  version: 1;
  name: string;
  mode: StudioMode;
  assets: ImageAsset[];
  layers: Layer[];
  activeLayer: string;
  forces: ForceField[];
  physics: PhysicsConfig;
  interaction: InteractionConfig;
  camera: CameraConfig;
  light: LightConfig;
  environment: EnvironmentConfig;
  background: BackgroundConfig;
  render: RenderConfig;
  timeline: TimelineConfig;
}

/** The part of a layer that, when changed, forces the image to be sampled again. */
export const samplingDependencies = (layer: Layer, assetKeys: (id: string) => string): string =>
  JSON.stringify([layer.assets.map(assetKeys), layer.sampling, layer.depth.method, layer.depth.smoothing, layer.depth.noise, layer.depth.noiseScale, layer.depth.resolution]);
