import type {
  Appearance, AreaMask, BackgroundConfig, CameraConfig, DepthConfig, Deformer, DeformerType, Emitter, EnvironmentConfig, ForceField, ForceType, Formation,
  ImageProject, InteractionConfig, Layer, LightConfig, MicroMotion, MorphConfig, PhysicsConfig, RenderConfig, SamplingConfig, TimelineConfig,
} from "./types";

let idCounter = 0;
/** Short unique id; deterministic enough for a session, unique enough across saved projects. */
export function newId(prefix = "id"): string {
  idCounter = (idCounter + 1) % 0xffffff;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function defaultSampling(): SamplingConfig {
  return {
    count: 120_000,
    resolution: 768,
    seed: 7,
    placement: { uniform: 0, random: 0, poisson: 0.55, organic: 0.45 },
    importance: { base: 0.35, adaptive: 0.55, edge: 0.5, brightness: 0, color: 0.15, detail: 0.5 },
    spacing: 1,
    edgeDensity: 0.5,
    detailPreservation: 0.5,
    densityDistribution: 1,
    randomness: 0.55,
    colorPreservation: 1,
    brightnessSensitivity: 1,
    contrastSensitivity: 1,
    invertBrightness: false,
    minSize: 0.55,
    maxSize: 1.5,
    background: { mode: "alpha", threshold: 0.12, feather: 0.1 },
    alphaThreshold: 0.04,
    regions: 6,
  };
}

export function defaultDepth(): DepthConfig {
  return {
    method: "flat", strength: 0.5, invert: false, offset: 0, rangeMin: 0, rangeMax: 1, thickness: 0.06, falloff: 0, distortion: 0,
    smoothing: 0.35, noise: 0, noiseScale: 1.5, resolution: 1,
  };
}

export function defaultAppearance(): Appearance {
  return {
    shape: "dust", customShapeUrl: "", size: 1.25, sizeVariation: 0.45, minPx: 0.7, maxPx: 12, aspect: 1, rotation: 0, spin: 0,
    opacity: 0.95, brightness: 1, contrast: 1, saturation: 1, hueShift: 0,
    colorMode: "original", palette: ["#0b1d3a", "#2a6fdb", "#7fd6ff", "#ffffff"], mono: "#ffffff", colorVariation: 0.08, quantizeLevels: 6, colorBlend: 1,
    glow: 0, glowRadius: 1.8, softness: 0.35, sharpness: 0.5, blend: "alpha", motionBlur: 0, colorAnimSpeed: 0.25, colorAnimAmount: 0,
  };
}

export function defaultMotion(): MicroMotion {
  return { amount: 0.25, speed: 0.6, scale: 1, floating: 0.35, oscillation: 0.15, drift: 0.2, random: 0.25, noise: 0.5, depthMovement: 0.15, breathing: 0.1 };
}

export function defaultFormation(): Formation {
  return {
    mode: "assemble", progress: 1, easing: "outCubic", stagger: 0.35, staggerBy: "random", strength: 1.6, randomness: 0.5, direction: [-1, 0.2, 0],
    turns: 1.25, start: [0, 0, 0], scatterShape: "sphere", groupCount: 6, fade: 0, stiffness: 38, damping: 9,
  };
}

export function defaultDeformer(type: DeformerType = "waveH"): Deformer {
  return {
    id: newId("df"), type, enabled: true, strength: 0.5, frequency: 2.5, amplitude: 0.12, speed: 0.8, direction: [1, 0, 0], radius: 1.2, falloff: 1,
    offset: [0, 0, 0], phase: 0, scale: 1, distortion: 0, iterations: 3,
  };
}

export function defaultForce(type: ForceType = "wind"): ForceField {
  return {
    id: newId("fo"), type, enabled: true, position: type === "floor" ? [0, -1, 0] : [0, 0, 0],
    direction: type === "gravity" ? [0, -1, 0] : type === "floor" ? [0, 1, 0] : [1, 0.15, 0], radius: type === "sphere" ? 0.5 : 1.5, strength: 0.6,
    falloff: 1, speed: 1, influence: 1, animAmount: 0, animSpeed: 1, animPhase: 0, scale: 1.2,
  };
}

/** Off by default, so existing projects and presets render exactly as before. The values describe a gentle dust stream towards the left. */
export function defaultArea(): AreaMask {
  return { shape: "all", angle: 3.14159, coverage: 0.45, x: 0.5, y: 0.35, radius: 0.25, softness: 0.4, invert: false, paint: "" };
}

export function defaultEmitter(): Emitter {
  return {
    enabled: false, style: "stream", life: 3.2, lifeVariation: 0.35, period: 4, wave: 0.6, delay: 0.4, ramp: 2.5, prewarm: false, intensity: 1,
    count: 60_000, source: "edge", facing: 0.6, jitter: 0.012,
    direction: "angle", angle: Math.PI, elevation: 0, spread: 0.5, reverse: false,
    reach: 1.4, speedVariation: 0.5, drag: 1.2, wind: [0, 0, 0], gravity: 0, turbulence: 0.25, turbulenceScale: 1.6, swirl: 0,
    size: 1, sizeStart: 0.9, sizeEnd: 0.4, sizeVariation: 0.4, opacity: 0.9, fadeIn: 0.1, fadeOut: 0.55, streak: 0, twinkle: 0,
    tint: "#ffffff", tintAmount: 0, blend: "layer",
    area: defaultArea(),
  };
}

export function defaultMorph(): MorphConfig {
  return { mapping: "spatial", path: "direct", position: 0, artistic: 0.5, colorFollow: 1 };
}

export function defaultPhysics(): PhysicsConfig {
  return { enabled: true, drag: 0.6, friction: 0.15, damping: 1.4, maxSpeed: 14, restitution: 0.45, substeps: 1 };
}

export function defaultInteraction(): InteractionConfig {
  return { enabled: true, mode: "repel", radius: 0.38, strength: 1, falloff: 1.6, speed: 1, influence: 1, recovery: 1, maxPointers: 3, burst: true };
}

export function defaultCamera(mode: "2d" | "3d"): CameraConfig {
  return mode === "2d"
    ? { projection: "orthographic", fov: 45, distance: 3, yaw: 0, pitch: 0, target: [0, 0, 0], near: 0.05, far: 60, autoRotate: 0 }
    : { projection: "perspective", fov: 42, distance: 3.3, yaw: 0.35, pitch: 0.12, target: [0, 0, 0], near: 0.05, far: 60, autoRotate: 0 };
}

export function defaultLight(): LightConfig {
  return { enabled: false, ambient: 0.45, intensity: 1, color: "#ffffff", azimuth: -0.7, elevation: 0.7, specular: 0.25, rim: 0.2, influence: 0.8 };
}

export function defaultEnvironment(): EnvironmentConfig {
  return {
    ambientCount: 8000, ambientSize: 0.9, ambientOpacity: 0.5, ambientSpread: 1.1, ambientDrift: 0.3,
    backgroundCount: 0, backgroundOpacity: 0.25,
    streamCount: 0, streamSpeed: 0.6, streamAngle: 0, streamLength: 1,
    dispersion: {
      amount: 0, angle: 3.14159, spread: 0.55, start: 0.55, edgeBias: 0.6, noise: 0.5, fade: 0.55, distance: 0.9,
      animate: false, style: "flow", gather: false, cycle: 4.5, wave: 0.6, delay: 0.4, ramp: 3, area: defaultArea(),
    },
    movementIntensity: 1, haze: 0, hazeColor: "#9db4d8", grain: 0, fog: 0, fogColor: "#0b0e14", scattering: 0,
    bloom: 0, bloomThreshold: 0.55, bloomRadius: 1, blur: 0, trails: 0, vignette: 0,
  };
}

export function defaultBackground(): BackgroundConfig {
  return { mode: "solid", color: "#f4f4f0", color2: "#dcdcd4" };
}

export function defaultRender(): RenderConfig {
  return { quality: "high", particleCap: 400_000, renderScale: 1, adaptive: true, targetFps: 50, postFx: true };
}

export function defaultTimeline(): TimelineConfig {
  return { duration: 6, speed: 1, loop: "loop", autoplay: false, layers: [], triggers: [] };
}

export function makeLayer(name: string, assets: string[]): Layer {
  return {
    id: newId("ly"), name, visible: true, locked: false, opacity: 1, group: "", assets,
    transform: { x: 0, y: 0, z: 0, scale: 1, rotation: 0, flipX: false, flipY: false },
    sampling: defaultSampling(), depth: defaultDepth(), appearance: defaultAppearance(), motion: defaultMotion(), formation: defaultFormation(),
    deformers: [], morph: defaultMorph(), emitter: defaultEmitter(),
  };
}

export function defaultProject(mode: "2d" | "3d" = "2d"): ImageProject {
  return {
    version: 1, name: "Untitled image particles", mode, assets: [], layers: [], activeLayer: "",
    forces: [], physics: defaultPhysics(), interaction: defaultInteraction(), camera: defaultCamera(mode), light: defaultLight(),
    environment: defaultEnvironment(), background: defaultBackground(), render: defaultRender(), timeline: defaultTimeline(),
  };
}

/** Cheap content fingerprint for strings that are too long to compare (data URLs). */
export function fingerprint(text: string): string {
  let h = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(text.length / 4096));
  for (let i = 0; i < text.length; i += step) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return `${text.length.toString(36)}-${h.toString(36)}`;
}
