/**
 * Parameter registry: the single source of truth for numeric ranges and for what the timeline can animate.
 *
 * Path grammar (used by timeline tracks and the animation overlay; emitter settings live on the layer: layer.<id>.emitter.reach):
 *   camera.yaw, light.intensity, environment.bloom, physics.drag, interaction.strength    — global
 *   layer.<layerId>.<relative path>                                                      — a layer
 *   layer.<layerId>.deformer.<deformerId>.<key>                                          — a deformer on a layer
 *   force.<forceId>.<key>                                                                — a force field
 */
import { DEFORMER_TYPES, FORCE_TYPES } from "./types";
import type { ImageProject, Layer } from "./types";

export interface ParamDef {
  /** Path relative to its scope (layer / global). */
  path: string;
  label: string;
  group: string;
  min: number;
  max: number;
  step: number;
  /** Range-checked on load but not animatable (it only takes effect when the layer is rebuilt, or it is a start-up constant). */
  static?: boolean;
}

const p = (path: string, label: string, group: string, min: number, max: number, step = 0.01): ParamDef => ({ path, label, group, min, max, step });
const st = (path: string, label: string, group: string, min: number, max: number, step = 0.01): ParamDef => ({ path, label, group, min, max, step, static: true });

export const LAYER_PARAMS: ParamDef[] = [
  p("opacity", "Layer opacity", "Layer", 0, 1),
  p("transform.x", "Position X", "Layer", -3, 3),
  p("transform.y", "Position Y", "Layer", -3, 3),
  p("transform.z", "Position Z", "Layer", -3, 3),
  p("transform.scale", "Scale", "Layer", 0.05, 4),
  p("transform.rotation", "Rotation", "Layer", -6.2832, 6.2832),

  p("sampling.count", "Particle count", "Conversion", 500, 2_000_000, 500),
  p("sampling.resolution", "Sampling resolution", "Conversion", 96, 2048, 32),
  p("sampling.spacing", "Poisson spacing", "Conversion", 0.3, 3),
  p("sampling.edgeDensity", "Edge density", "Conversion", 0, 2),
  p("sampling.detailPreservation", "Detail preservation", "Conversion", 0, 2),
  p("sampling.densityDistribution", "Density distribution", "Conversion", 0.3, 3),
  p("sampling.randomness", "Randomness", "Conversion", 0, 1),
  p("sampling.colorPreservation", "Colour preservation", "Conversion", 0, 1),
  p("sampling.brightnessSensitivity", "Brightness sensitivity", "Conversion", 0, 3),
  p("sampling.contrastSensitivity", "Contrast sensitivity", "Conversion", 0, 3),
  p("sampling.minSize", "Minimum size", "Conversion", 0.1, 3),
  p("sampling.maxSize", "Maximum size", "Conversion", 0.1, 4),
  p("sampling.alphaThreshold", "Alpha threshold", "Conversion", 0, 1),
  p("sampling.regions", "Colour regions", "Conversion", 1, 12, 1),

  p("depth.strength", "Depth strength", "Depth", -3, 3),
  p("depth.offset", "Depth offset", "Depth", -1, 1),
  p("depth.rangeMin", "Depth range min", "Depth", 0, 1),
  p("depth.rangeMax", "Depth range max", "Depth", 0, 1),
  p("depth.thickness", "Volume thickness", "Depth", 0, 2),
  p("depth.falloff", "Depth falloff", "Depth", 0, 1),
  p("depth.distortion", "Depth distortion", "Depth", -1, 1),
  p("depth.smoothing", "Depth smoothing", "Depth", 0, 1),
  p("depth.noise", "Depth noise", "Depth", 0, 1),
  p("depth.noiseScale", "Depth noise scale", "Depth", 0.2, 8),
  p("depth.resolution", "Depth resolution", "Depth", 0.1, 1),

  p("appearance.size", "Particle size", "Appearance", 0.1, 8),
  p("appearance.sizeVariation", "Size variation", "Appearance", 0, 1),
  p("appearance.minPx", "Min size (px)", "Appearance", 0, 8),
  p("appearance.maxPx", "Max size (px)", "Appearance", 1, 64),
  p("appearance.aspect", "Aspect", "Appearance", 0.2, 5),
  p("appearance.rotation", "Rotation", "Appearance", -6.2832, 6.2832),
  p("appearance.spin", "Spin", "Appearance", -4, 4),
  p("appearance.opacity", "Opacity", "Appearance", 0, 1),
  p("appearance.brightness", "Brightness", "Appearance", 0, 3),
  p("appearance.contrast", "Contrast", "Appearance", 0, 3),
  p("appearance.saturation", "Saturation", "Appearance", 0, 3),
  p("appearance.hueShift", "Hue shift", "Appearance", -1, 1),
  p("appearance.colorVariation", "Colour variation", "Appearance", 0, 1),
  p("appearance.quantizeLevels", "Quantize levels", "Appearance", 2, 32, 1),
  p("appearance.colorBlend", "Colour blend", "Appearance", 0, 1),
  p("appearance.glow", "Glow", "Appearance", 0, 3),
  p("appearance.glowRadius", "Glow radius", "Appearance", 1, 6),
  p("appearance.softness", "Softness", "Appearance", 0, 1),
  p("appearance.sharpness", "Edge sharpness", "Appearance", 0, 1),
  p("appearance.motionBlur", "Motion blur", "Appearance", 0, 1),
  p("appearance.colorAnimSpeed", "Colour anim speed", "Appearance", -3, 3),
  p("appearance.colorAnimAmount", "Colour anim amount", "Appearance", 0, 1),

  p("motion.amount", "Micro-motion amount", "Motion", 0, 2),
  p("motion.speed", "Micro-motion speed", "Motion", 0, 4),
  p("motion.scale", "Micro-motion scale", "Motion", 0.1, 6),
  p("motion.floating", "Floating", "Motion", 0, 1),
  p("motion.oscillation", "Oscillation", "Motion", 0, 1),
  p("motion.drift", "Drift", "Motion", 0, 1),
  p("motion.random", "Random movement", "Motion", 0, 1),
  p("motion.noise", "Noise movement", "Motion", 0, 1),
  p("motion.depthMovement", "Depth movement", "Motion", 0, 1),
  p("motion.breathing", "Breathing", "Motion", 0, 1),

  p("formation.progress", "Formation progress", "Formation", 0, 1),
  p("formation.stagger", "Stagger", "Formation", 0, 1),
  p("formation.strength", "Distance", "Formation", 0, 8),
  p("formation.randomness", "Randomness", "Formation", 0, 1),
  p("formation.turns", "Spiral turns", "Formation", 0, 6),
  p("formation.fade", "Fade while dispersed", "Formation", 0, 1),
  p("formation.stiffness", "Spring stiffness", "Formation", 0, 160),
  p("formation.damping", "Spring damping", "Formation", 0.5, 40),

  p("emitter.intensity", "Emission intensity", "Emission", 0, 1),
  st("emitter.life", "Particle life (s)", "Emission", 0.3, 20, 0.05),
  st("emitter.lifeVariation", "Life variation", "Emission", 0, 1),
  st("emitter.period", "Cycle period (s)", "Emission", 0.5, 30, 0.1),
  st("emitter.wave", "Wave width", "Emission", 0, 1),
  st("emitter.delay", "Start delay (s)", "Emission", 0, 30, 0.1),
  st("emitter.ramp", "Ramp-up (s)", "Emission", 0, 30, 0.1),
  st("emitter.count", "Emitted particles", "Emission", 500, 400_000, 500),
  st("emitter.facing", "Facing side", "Emission", 0, 1),
  p("emitter.jitter", "Birth scatter", "Emission", 0, 0.2, 0.001),
  p("emitter.angle", "Direction angle", "Emission", -6.2832, 6.2832),
  p("emitter.elevation", "Depth tilt", "Emission", -1.5708, 1.5708),
  p("emitter.spread", "Spread", "Emission", 0, 3.1416),
  p("emitter.reach", "Reach", "Emission", 0.05, 8),
  p("emitter.speedVariation", "Speed variation", "Emission", 0, 1),
  p("emitter.drag", "Easing (drag)", "Emission", -3, 6),
  p("emitter.wind.0", "Wind X", "Emission", -3, 3),
  p("emitter.wind.1", "Wind Y", "Emission", -3, 3),
  p("emitter.wind.2", "Wind Z", "Emission", -3, 3),
  p("emitter.gravity", "Gravity", "Emission", -3, 3),
  p("emitter.turbulence", "Turbulence", "Emission", 0, 2),
  p("emitter.turbulenceScale", "Turbulence scale", "Emission", 0.2, 8),
  p("emitter.swirl", "Swirl", "Emission", -6.2832, 6.2832),
  p("emitter.size", "Particle size", "Emission", 0.1, 6),
  p("emitter.sizeStart", "Size at birth", "Emission", 0, 4),
  p("emitter.sizeEnd", "Size at death", "Emission", 0, 4),
  p("emitter.sizeVariation", "Size variation", "Emission", 0, 1),
  p("emitter.opacity", "Opacity", "Emission", 0, 1),
  p("emitter.fadeIn", "Fade in", "Emission", 0, 0.5),
  p("emitter.fadeOut", "Fade out", "Emission", 0, 1),
  p("emitter.streak", "Streak", "Emission", 0, 1),
  p("emitter.twinkle", "Twinkle", "Emission", 0, 1),
  p("emitter.tintAmount", "Tint amount", "Emission", 0, 1),
  st("emitter.area.angle", "Area side angle", "Emission", -6.2832, 6.2832),
  st("emitter.area.coverage", "Area coverage", "Emission", 0, 1),
  st("emitter.area.x", "Area centre X", "Emission", -0.5, 1.5, 0.005),
  st("emitter.area.y", "Area centre Y", "Emission", -0.5, 1.5, 0.005),
  st("emitter.area.radius", "Area radius", "Emission", 0, 2, 0.005),
  st("emitter.area.softness", "Area softness", "Emission", 0, 1),

  p("morph.position", "Morph position", "Morph", 0, 16, 0.01),
  p("morph.artistic", "Artistic path", "Morph", 0, 1),
  p("morph.colorFollow", "Colour follow", "Morph", 0, 1),
];

export const DEFORMER_PARAMS: ParamDef[] = [
  p("strength", "Strength", "Deform", -3, 3),
  p("frequency", "Frequency", "Deform", 0, 16),
  p("amplitude", "Amplitude", "Deform", 0, 2),
  p("speed", "Speed", "Deform", -6, 6),
  p("radius", "Radius", "Deform", 0.02, 4),
  p("falloff", "Falloff", "Deform", 0, 6),
  p("phase", "Phase", "Deform", -6.2832, 6.2832),
  p("scale", "Scale", "Deform", 0.05, 8),
  p("distortion", "Distortion", "Deform", 0, 2),
  p("iterations", "Iterations", "Deform", 1, 6, 1),
  p("direction.0", "Direction X", "Deform", -1, 1),
  p("direction.1", "Direction Y", "Deform", -1, 1),
  p("direction.2", "Direction Z", "Deform", -1, 1),
  p("offset.0", "Offset X", "Deform", -3, 3),
  p("offset.1", "Offset Y", "Deform", -3, 3),
  p("offset.2", "Offset Z", "Deform", -3, 3),
];

export const FORCE_PARAMS: ParamDef[] = [
  p("strength", "Strength", "Force", -8, 8),
  p("radius", "Radius", "Force", 0.02, 6),
  p("falloff", "Falloff", "Force", 0, 6),
  p("speed", "Speed", "Force", 0, 8),
  p("influence", "Influence", "Force", 0, 2),
  p("animAmount", "Animation amount", "Force", 0, 2),
  p("animSpeed", "Animation speed", "Force", 0, 8),
  p("scale", "Scale", "Force", 0.05, 8),
  p("position.0", "Position X", "Force", -3, 3),
  p("position.1", "Position Y", "Force", -3, 3),
  p("position.2", "Position Z", "Force", -3, 3),
  p("direction.0", "Direction X", "Force", -1, 1),
  p("direction.1", "Direction Y", "Force", -1, 1),
  p("direction.2", "Direction Z", "Force", -1, 1),
];

export const GLOBAL_PARAMS: ParamDef[] = [
  p("camera.yaw", "Camera yaw", "Camera", -6.2832, 6.2832),
  p("camera.pitch", "Camera pitch", "Camera", -1.5, 1.5),
  p("camera.distance", "Camera distance", "Camera", 0.6, 20),
  p("camera.fov", "Camera FOV", "Camera", 15, 100, 1),
  p("camera.target.0", "Camera target X", "Camera", -3, 3),
  p("camera.target.1", "Camera target Y", "Camera", -3, 3),
  p("camera.target.2", "Camera target Z", "Camera", -3, 3),
  p("camera.autoRotate", "Auto rotate", "Camera", -2, 2),
  p("light.ambient", "Light ambient", "Lighting", 0, 2),
  p("light.intensity", "Light intensity", "Lighting", 0, 4),
  p("light.azimuth", "Light azimuth", "Lighting", -6.2832, 6.2832),
  p("light.elevation", "Light elevation", "Lighting", -1.5, 1.5),
  p("light.specular", "Light specular", "Lighting", 0, 2),
  p("light.rim", "Light rim", "Lighting", 0, 2),
  p("light.influence", "Light influence", "Lighting", 0, 1),
  p("physics.drag", "Drag", "Physics", 0, 6),
  p("physics.friction", "Friction", "Physics", 0, 4),
  p("physics.damping", "Damping", "Physics", 0, 8),
  p("interaction.radius", "Interaction radius", "Interaction", 0.02, 3),
  p("interaction.strength", "Interaction strength", "Interaction", 0, 8),
  p("interaction.recovery", "Interaction recovery", "Interaction", 0.1, 8),
  p("environment.ambientOpacity", "Ambient opacity", "Environment", 0, 1),
  p("environment.ambientSpread", "Ambient spread", "Environment", 0.2, 4),
  p("environment.ambientDrift", "Ambient drift", "Environment", 0, 3),
  p("environment.backgroundOpacity", "Background particles", "Environment", 0, 1),
  p("environment.streamSpeed", "Stream speed", "Environment", 0, 4),
  p("environment.movementIntensity", "Movement intensity", "Environment", 0, 4),
  p("environment.haze", "Haze", "Environment", 0, 1),
  p("environment.grain", "Grain", "Environment", 0, 1),
  p("environment.fog", "Depth fog", "Environment", 0, 1),
  p("environment.scattering", "Light scattering", "Environment", 0, 1),
  p("environment.bloom", "Bloom", "Environment", 0, 3),
  p("environment.bloomThreshold", "Bloom threshold", "Environment", 0, 1.5),
  p("environment.bloomRadius", "Bloom radius", "Environment", 0.2, 4),
  p("environment.blur", "Blur", "Environment", 0, 1),
  p("environment.trails", "Trails", "Environment", 0, 0.98),
  p("environment.vignette", "Vignette", "Environment", 0, 1),
  p("environment.dispersion.amount", "Dispersion amount", "Environment", 0, 1),
  p("environment.dispersion.angle", "Dispersion angle", "Environment", -6.2832, 6.2832),
  p("environment.dispersion.spread", "Dispersion spread", "Environment", 0, 1),
  p("environment.dispersion.start", "Dispersion start", "Environment", 0, 1),
  p("environment.dispersion.distance", "Dispersion distance", "Environment", 0, 4),
  p("environment.dispersion.fade", "Dispersion fade", "Environment", 0, 1),
  st("environment.dispersion.cycle", "Dispersion cycle (s)", "Environment", 0.5, 30, 0.1),
  st("environment.dispersion.wave", "Dispersion wave", "Environment", 0, 1),
  st("environment.dispersion.delay", "Dispersion start delay (s)", "Environment", 0, 30, 0.1),
  st("environment.dispersion.ramp", "Dispersion build-up (s)", "Environment", 0, 30, 0.1),
  p("environment.dispersion.area.angle", "Dispersion area angle", "Environment", -6.2832, 6.2832),
  p("environment.dispersion.area.coverage", "Dispersion area coverage", "Environment", 0, 1),
  p("environment.dispersion.area.x", "Dispersion area X", "Environment", -0.5, 1.5, 0.005),
  p("environment.dispersion.area.y", "Dispersion area Y", "Environment", -0.5, 1.5, 0.005),
  p("environment.dispersion.area.radius", "Dispersion area radius", "Environment", 0, 2, 0.005),
  p("environment.dispersion.area.softness", "Dispersion area softness", "Environment", 0, 1),
];

const layerRanges = new Map(LAYER_PARAMS.map((d) => [d.path, d]));
const deformerRanges = new Map(DEFORMER_PARAMS.map((d) => [d.path, d]));
const forceRanges = new Map(FORCE_PARAMS.map((d) => [d.path, d]));
const globalRanges = new Map(GLOBAL_PARAMS.map((d) => [d.path, d]));

/** Range of a path relative to a layer ("appearance.size"), or undefined when it is not a bounded number. */
export const layerParam = (rel: string): ParamDef | undefined => layerRanges.get(rel);
export const deformerParam = (rel: string): ParamDef | undefined => deformerRanges.get(rel);
export const forceParam = (rel: string): ParamDef | undefined => forceRanges.get(rel);
export const globalParam = (rel: string): ParamDef | undefined => globalRanges.get(rel);

/** Resolves any animatable path to its definition. */
export function resolveParam(path: string): ParamDef | undefined {
  if (path.startsWith("layer.")) {
    const rest = path.slice(6);
    const dot = rest.indexOf(".");
    if (dot < 0) return undefined;
    const tail = rest.slice(dot + 1);
    if (tail.startsWith("deformer.")) {
      const parts = tail.slice(9).split(".");
      return deformerRanges.get(parts.slice(1).join("."));
    }
    return layerRanges.get(tail);
  }
  if (path.startsWith("force.")) {
    const rest = path.slice(6);
    const dot = rest.indexOf(".");
    return dot < 0 ? undefined : forceRanges.get(rest.slice(dot + 1));
  }
  return globalRanges.get(path);
}

export interface AnimatableParam extends ParamDef {
  /** Full path, ready to use in a track. */
  full: string;
  owner: string;
  value: number;
}

function readPath(root: unknown, rel: string): number | undefined {
  let node: unknown = root;
  for (const part of rel.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "number" && Number.isFinite(node) ? node : undefined;
}

/** Every numeric parameter the timeline can animate in this project, with its current value. */
export function listAnimatable(project: ImageProject): AnimatableParam[] {
  const out: AnimatableParam[] = [];
  for (const layer of project.layers) {
    for (const def of LAYER_PARAMS) {
      if (def.static) continue;
      const value = readPath(layer, def.path);
      if (value !== undefined) out.push({ ...def, full: `layer.${layer.id}.${def.path}`, owner: layer.name, value });
    }
    for (const d of layer.deformers) {
      for (const def of DEFORMER_PARAMS) {
        const value = readPath(d, def.path);
        if (value !== undefined) out.push({ ...def, full: `layer.${layer.id}.deformer.${d.id}.${def.path}`, owner: `${layer.name} · ${d.type}`, value });
      }
    }
  }
  for (const f of project.forces) {
    for (const def of FORCE_PARAMS) {
      const value = readPath(f, def.path);
      if (value !== undefined) out.push({ ...def, full: `force.${f.id}.${def.path}`, owner: `Force · ${f.type}`, value });
    }
  }
  for (const def of GLOBAL_PARAMS) {
    const value = readPath(project, def.path);
    if (value !== undefined) out.push({ ...def, full: def.path, owner: "Scene", value });
  }
  return out;
}

/** Current (un-animated) value of a track path in a project. */
export function readParam(project: ImageProject, path: string): number | undefined {
  if (path.startsWith("layer.")) {
    const rest = path.slice(6), dot = rest.indexOf(".");
    if (dot < 0) return undefined;
    const layer = project.layers.find((l) => l.id === rest.slice(0, dot));
    if (!layer) return undefined;
    const tail = rest.slice(dot + 1);
    if (tail.startsWith("deformer.")) {
      const parts = tail.slice(9).split(".");
      const d = layer.deformers.find((x) => x.id === parts[0]);
      return d ? readPath(d, parts.slice(1).join(".")) : undefined;
    }
    return readPath(layer, tail);
  }
  if (path.startsWith("force.")) {
    const rest = path.slice(6), dot = rest.indexOf(".");
    if (dot < 0) return undefined;
    const f = project.forces.find((x) => x.id === rest.slice(0, dot));
    return f ? readPath(f, rest.slice(dot + 1)) : undefined;
  }
  return readPath(project, path);
}

/** Paths that make sense but are not numbers in the registry still need clamping when a project is loaded. */
export const KNOWN_DEFORMERS: readonly string[] = DEFORMER_TYPES;
export const KNOWN_FORCES: readonly string[] = FORCE_TYPES;

export function layerLabel(layer: Layer): string {
  return layer.name || "Layer";
}
