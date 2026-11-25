/**
 * Preset library for the 3D "Appear" tab, ported from the 2D studio.
 *
 *  - appearancePresets3D: particle styles. They only change how particles are drawn, never the shape.
 *  - structurePresets3D:  recipes built on the structure engine (edge, interior, flow strands, ramp, animation).
 *  - appearanceLooks3D:   complete scenes (generator + palette + backdrop + appearance).
 */
import type { GeneratorId, Look, PaletteStop } from "../types";
import type { Appearance3DPatch } from "./types";

export interface AppearancePreset3D {
  name: string;
  tag: string;
  /** Two swatch colours for the preset tile. */
  swatch: [string, string];
  patch: Appearance3DPatch;
}

export interface AppearanceLook3D {
  name: string;
  tag: string;
  swatch: [string, string];
  generator: GeneratorId;
  /** Applied on top of the generator's own look. Only colours and atmosphere; sizes stay as the generator set them. */
  look: Partial<Look>;
  appearance: Appearance3DPatch;
}

const pal = (...colors: string[]): PaletteStop[] => colors.map((color, i) => ({ t: colors.length === 1 ? 0 : i / (colors.length - 1), color }));

export const appearancePresets3D: AppearancePreset3D[] = [
  {
    name: "Pure Dust", tag: "Fine · crisp · dense", swatch: ["#f2f6fa", "#8ea3b0"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1, sizeVariation: 0.75, brightness: 1.1, opacity: 0.95, sharpness: 1, brightnessVariation: 0.65, opacityVariation: 0.5, microScale: 1 },
      mix: { core: 94, glow: 0, atmospheric: 6, spark: 0 },
      glow: { enabled: true, intensity: 0.5, probability: 0.06, halo: 0 },
      depth: { enabled: true, amount: 0.35, layers: 0.5, perspective: 0.4, opacity: 0.5, brightness: 0.45, drift: 0.2 },
      accents: { glints: 0.1, flicker: 0, pulse: 0 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0, depthTint: 0.15, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Arctic Light", tag: "White & cool cyan", swatch: ["#ffffff", "#6fd0ff"],
    patch: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1, sizeVariation: 0.55, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 82, glow: 12, atmospheric: 4, spark: 2 },
      glow: { enabled: true, intensity: 0.85, radius: 3, softness: 0.55, halo: 0.2, falloff: "Smooth", probability: 0.3 },
      depth: { enabled: true, amount: 0.4, layers: 0.5, perspective: 0.5 },
      accents: { glints: 0.3, flicker: 0.2, pulse: 0.1 },
      light: { rim: 0.2, hollow: 0, sheen: 0 },
      color: { mode: "Ice", intensity: 1.05, hue: 0.12, depthTint: 0.25, velocity: 0.2 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Deep Space", tag: "Layers · sparse accents", swatch: ["#cfd8ff", "#5b6bd6"],
    patch: {
      enabled: true, style: "Starfield", quality: "Balanced", distribution: "Layered",
      core: { profile: "Auto", size: 1, sizeVariation: 0.7, brightness: 1, opacity: 1, sharpness: 0.9, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 86, glow: 3, atmospheric: 8, spark: 3 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.15, halo: 0.15 },
      depth: { enabled: true, amount: 0.85, layers: 0.4, perspective: 0.8, opacity: 0.8, brightness: 0.7, drift: 0.4 },
      accents: { glints: 0.35, flicker: 0.3, pulse: 0.1 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.35, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Aurora Dust", tag: "Cool hues · soft glow", swatch: ["#7dffd0", "#7a8cff"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "Balanced", distribution: "Clustered",
      core: { profile: "Auto", size: 1.1, sizeVariation: 0.7, brightness: 1.05, opacity: 0.95, sharpness: 0.85, brightnessVariation: 0.6, opacityVariation: 0.45 },
      mix: { core: 70, glow: 20, atmospheric: 10, spark: 0 },
      glow: { enabled: true, intensity: 0.8, radius: 4, softness: 0.85, halo: 0.2, falloff: "Gaussian", probability: 0.25 },
      depth: { enabled: true, amount: 0.5, layers: 0.5, perspective: 0.5, drift: 0.35 },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.25 },
      light: { rim: 0, hollow: 0, sheen: 0.25, sheenAngle: 20, sheenSpeed: 0.4, sheenWidth: 0.3 },
      color: { mode: "Original", intensity: 1, hue: 0.55, depthTint: 0.35, velocity: 0.15 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Stellar", tag: "Sharp · rare bright stars", swatch: ["#ffffff", "#ffe2a0"],
    patch: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Sparse",
      core: { profile: "Auto", size: 0.9, sizeVariation: 0.8, brightness: 1, opacity: 1, sharpness: 1, brightnessVariation: 0.8, opacityVariation: 0.5 },
      mix: { core: 88, glow: 4, atmospheric: 2, spark: 6 },
      glow: { enabled: true, intensity: 1.1, radius: 3.2, probability: 0.2, halo: 0.25 },
      depth: { enabled: true, amount: 0.5, layers: 0.45, perspective: 0.5 },
      accents: { glints: 0.6, flicker: 0.35, pulse: 0.2 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.1, velocity: 0.2 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Ghost Particles", tag: "Faint · slow · soft", swatch: ["#c8d4e0", "#6a7a8c"],
    patch: {
      enabled: true, style: "Soft", quality: "Balanced", distribution: "Gaussian",
      core: { profile: "Auto", size: 1, sizeVariation: 0.7, brightness: 0.85, opacity: 0.6, sharpness: 0.2, brightnessVariation: 0.6, opacityVariation: 0.6 },
      mix: { core: 60, glow: 0, atmospheric: 40, spark: 0 },
      glow: { enabled: false },
      depth: { enabled: true, amount: 0.7, layers: 0.4, perspective: 0.3, opacity: 0.8, brightness: 0.6, drift: 0.6 },
      accents: { glints: 0, flicker: 0, pulse: 0.05 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 0.9, hue: 0, depthTint: 0.3, velocity: 0 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Crystal Energy", tag: "Bright cores · cyan light", swatch: ["#eaffff", "#2fc8ff"],
    patch: {
      enabled: true, style: "Energy", quality: "High", distribution: "Balanced",
      core: { profile: "Auto", size: 1, sizeVariation: 0.5, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.3 },
      mix: { core: 70, glow: 22, atmospheric: 2, spark: 6 },
      glow: { enabled: true, intensity: 1.2, radius: 3.6, softness: 0.4, halo: 0.35, falloff: "Exponential", probability: 0.6 },
      depth: { enabled: true, amount: 0.4, layers: 0.5, perspective: 0.5 },
      accents: { glints: 0.5, flicker: 0.35, pulse: 0.3 },
      light: { rim: 0.3, hollow: 0, sheen: 0.45, sheenAngle: 35, sheenSpeed: 0.6, sheenWidth: 0.18 },
      color: { mode: "Ice", intensity: 1.15, hue: 0.1, depthTint: 0.2, velocity: 0.45 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
  {
    name: "Cinematic Dust", tag: "Near · mid · far layers", swatch: ["#ffe9c4", "#7a8ca8"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1.05, sizeVariation: 0.8, brightness: 1.05, opacity: 0.95, sharpness: 0.95, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 76, glow: 8, atmospheric: 12, spark: 4 },
      glow: { enabled: true, intensity: 0.9, radius: 3.4, softness: 0.6, halo: 0.2, probability: 0.2 },
      depth: { enabled: true, amount: 0.75, layers: 0.45, perspective: 0.7, opacity: 0.75, brightness: 0.6, drift: 0.35 },
      accents: { glints: 0.3, flicker: 0.15, pulse: 0.1 },
      light: { rim: 0.1, hollow: 0, sheen: 0.2 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.3, velocity: 0.15 },
      form: { kind: "Dot" },
      structure: { enabled: false },
    },
  },
];

const RECIPE_BASE: Appearance3DPatch = { enabled: true, quality: "High", light: { rim: 0, hollow: 0, sheen: 0 } };
const NO_FLOW = { contour: 0.8, outward: 0.1, curl: 0.3, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.4, speed: 0.2, turbulence: 0.3 };

export const structurePresets3D: AppearancePreset3D[] = [
  {
    name: "Gold Filament", tag: "Flow strands · gold to ember", swatch: ["#ffe27a", "#e8566a"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Natural", seed: 12,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.6, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.55, opacityVariation: 0.4 },
      mix: { core: 92, glow: 4, atmospheric: 2, spark: 2 },
      glow: { enabled: true, intensity: 0.7, radius: 3, probability: 0.08, halo: 0.12 },
      depth: { enabled: true, amount: 0.3, layers: 0.5, perspective: 0.4, opacity: 0.4, brightness: 0.4, drift: 0.15 },
      accents: { glints: 0.1, flicker: 0.1, pulse: 0.1 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0.1 },
      form: { kind: "Strand", share: 1, length: 1.5, width: 0.8, curl: 0.85, taper: 0.75, align: "Flow", glow: 0.3, size: 1 },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 0.55, width: 0.22, color: "#fff2b8", colorAmount: 0.4, serration: 0.35, serrationScale: 0.4, size: 0.1 },
        interior: { dim: 0.15, pattern: "Veins", scale: 0.5, strength: 0.7, angle: 20, warp: 0.6 },
        flow: { contour: 0.75, outward: 0.18, curl: 0.65, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.35, speed: 0.25, turbulence: 0.55 },
        ramp: { mode: "Axis", stops: ["#ffe27a", "#f4b13c", "#ff8a4a", "#e8566a"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.1, angle: 0, span: 0.8 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Neon Strands", tag: "Long strands · edge to core", swatch: ["#ff1fa0", "#ffffff"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Natural", seed: 22,
      core: { profile: "Auto", size: 0.75, sizeVariation: 0.5, brightness: 1.2, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 94, glow: 3, atmospheric: 0, spark: 3 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.1, halo: 0.18 },
      depth: { enabled: true, amount: 0.25, layers: 0.5, perspective: 0.3, opacity: 0.3, brightness: 0.3, drift: 0.1 },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.1 },
      color: { mode: "Original", intensity: 1.1, hue: 0, depthTint: 0, velocity: 0.15 },
      form: { kind: "Strand", share: 1, length: 2.1, width: 0.7, curl: 1, taper: 0.8, align: "Flow", glow: 0.45, size: 1 },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 0.7, width: 0.3, color: "", colorAmount: 0.5, serration: 0.2, serrationScale: 0.5, size: 0.1 },
        interior: { dim: 0, pattern: "None" },
        flow: { contour: 1, outward: 0.35, curl: 0.35, swirl: 0.1, radial: 0, directional: 0, angle: 0, scale: 0.3, speed: 0.3, turbulence: 0.5 },
        ramp: { mode: "Edge to Core", stops: ["#ff1fa0", "#ff63c0", "#ffd6f0", "#ffffff"], blend: 1, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.9 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Sparkle Veil", tag: "Glass sheet · edge light · veins", swatch: ["#9fefff", "#143c9a"],
    patch: {
      ...RECIPE_BASE, style: "Starfield", distribution: "Natural", seed: 32,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.75, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 80, glow: 10, atmospheric: 2, spark: 8 },
      glow: { enabled: true, intensity: 0.95, radius: 3.2, probability: 0.18, halo: 0.3 },
      depth: { enabled: true, amount: 0.35, layers: 0.5, perspective: 0.4, opacity: 0.4, brightness: 0.4, drift: 0.2 },
      accents: { glints: 0.45, flicker: 0.45, pulse: 0.2 },
      color: { mode: "Original", intensity: 1, hue: 0.05, depthTint: 0, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 1, width: 0.12, color: "#c8f6ff", colorAmount: 0.7, serration: 0.15, serrationScale: 0.3, size: 0.3 },
        interior: { dim: 0.55, pattern: "Veins", scale: 0.6, strength: 0.6, angle: 20, warp: 0.6 },
        flow: { ...NO_FLOW, contour: 0.8, curl: 0.4 },
        ramp: { mode: "Edge to Core", stops: ["#a8f2ff", "#2fa8ff", "#143c9a"], blend: 0.85, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.7 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Fractal Lace", tag: "Lacy edge · radial fans", swatch: ["#fff1a6", "#c8661e"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Natural", seed: 42,
      core: { profile: "Auto", size: 0.7, sizeVariation: 0.7, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 92, glow: 4, atmospheric: 0, spark: 4 },
      glow: { enabled: true, intensity: 0.85, radius: 3, probability: 0.12, halo: 0.2 },
      depth: { enabled: true, amount: 0.3, layers: 0.5, perspective: 0.4, opacity: 0.4, brightness: 0.4, drift: 0.15 },
      accents: { glints: 0.2, flicker: 0.2, pulse: 0.1 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 1, width: 0.28, color: "#fff0a0", colorAmount: 0.5, serration: 0.9, serrationScale: 0.35, size: 0.35 },
        interior: { dim: 0.3, pattern: "Radial Fans", scale: 0.6, strength: 0.8, angle: 20, warp: 0.4 },
        flow: { ...NO_FLOW, contour: 0.7, outward: 0.25, radial: 0.2 },
        ramp: { mode: "Edge to Core", stops: ["#fff1a6", "#ffc24a", "#c8661e", "#4a1c10"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.85 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Petal Outline", tag: "Confetti petals · ambient motes", swatch: ["#ff1744", "#ffb3c8"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Natural", seed: 52,
      core: { profile: "Auto", size: 0.9, sizeVariation: 0.7, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.6, opacityVariation: 0.4 },
      mix: { core: 80, glow: 12, atmospheric: 6, spark: 2 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.12, halo: 0.2 },
      depth: { enabled: true, amount: 0.45, layers: 0.5, perspective: 0.5, opacity: 0.5, brightness: 0.5, drift: 0.3 },
      accents: { glints: 0.3, flicker: 0.3, pulse: 0.2 },
      color: { mode: "Original", intensity: 1.05, hue: 0.05, depthTint: 0, velocity: 0.1 },
      form: { kind: "Petal", share: 0.9, length: 1, width: 0.9, curl: 0.5, taper: 0.5, aspect: 0.5, spin: 0.8, align: "Random", glow: 0.3, size: 0.8 },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 0.25, width: 0.15, color: "", colorAmount: 0.5, serration: 0, serrationScale: 0.5, size: 0.15 },
        interior: { dim: 0, pattern: "None" },
        flow: { ...NO_FLOW, contour: 0.7, outward: 0.3, curl: 0.5, speed: 0.3, turbulence: 0.5 },
        ramp: { mode: "Noise", stops: ["#ff1744", "#ff4d73", "#ffb3c8", "#ffffff"], blend: 0.9, shift: 0, scale: 1.4, speed: 0.1, variation: 0.3, angle: 0, span: 0.8 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Amber Mesh", tag: "Dot lattice · rim light", swatch: ["#ffe6a0", "#8a3c12"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Uniform", seed: 62,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.3, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.35, opacityVariation: 0.25 },
      mix: { core: 98, glow: 2, atmospheric: 0, spark: 0 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.06, halo: 0.15 },
      depth: { enabled: false },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.05 },
      light: { rim: 0, hollow: 0, sheen: 0.3, sheenAngle: 35, sheenSpeed: 0.4, sheenWidth: 0.2 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 1, width: 0.16, color: "#fff0b8", colorAmount: 0.55, serration: 0.1, serrationScale: 0.2, size: 0.3 },
        interior: { dim: 0.2, pattern: "Hex Mesh", scale: 0.3, strength: 0.6, angle: 20, warp: 0.1 },
        flow: { ...NO_FLOW, contour: 0.8 },
        ramp: { mode: "Edge to Core", stops: ["#ffe6a0", "#ff9a2a", "#8a3c12"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.06, angle: 0, span: 0.9 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Pulse Reveal", tag: "Assemble · dissolve · waves", swatch: ["#bfe8ff", "#ff9bd2"],
    patch: {
      ...RECIPE_BASE, style: "Luminous", distribution: "Natural", seed: 72,
      form: { kind: "Dot" },
      structure: {
        enabled: true, shapeAware: true,
        edge: { glow: 0.6, width: 0.18, color: "", colorAmount: 0.5, serration: 0, serrationScale: 0.5, size: 0.2 },
        interior: { dim: 0.2, pattern: "Contours", scale: 0.5, strength: 0.35, angle: 20, warp: 0.4 },
        ramp: { mode: "Edge to Core", stops: ["#ff9bd2", "#bfe8ff", "#ffffff"], blend: 0.8, shift: 0, scale: 1, speed: 0.05, variation: 0.08, angle: 0, span: 0.9 },
        anim: { waveMode: "Contour", waveStrength: 0.6, waveSpeed: 0.5, waveWidth: 0.12, waveCycles: 2, revealMode: "Edge In", revealTime: 4, revealHold: 2.5, revealSoft: 0.25, angle: 0 },
      },
    },
  },
];

const lookPatch = (palette: PaletteStop[], background: string, extra: Partial<Look> = {}): Partial<Look> => ({
  palette, background, blend: "additive", transparent: false, ...extra,
});

export const appearanceLooks3D: AppearanceLook3D[] = [
  {
    name: "Dust Figure", tag: "Figure made of dust", swatch: ["#eef4f8", "#8ea3b0"], generator: "form-human-body",
    look: lookPatch(pal("#f2f6f9", "#c3d2dc", "#8ea3b0", "#667c8b"), "#06141c", { vignette: 0.5 }),
    appearance: {
      ...appearancePresets3D[0].patch, seed: 11,
      core: { size: 1, sizeVariation: 0.85, brightness: 1.15, sharpness: 1, brightnessVariation: 0.75, opacityVariation: 0.55 },
      mix: { core: 90, glow: 2, atmospheric: 8, spark: 0 },
      depth: { enabled: true, amount: 0.55, layers: 0.5, perspective: 0.6, opacity: 0.6, brightness: 0.6, drift: 0.3 },
      light: { rim: 0.2, hollow: 0, sheen: 0.35, sheenAngle: 115, sheenSpeed: 0.3, sheenWidth: 0.3 },
    },
  },
  {
    name: "Gold Veil", tag: "Glittering silk", swatch: ["#ffc24a", "#fff0c2"], generator: "fabric",
    look: lookPatch(pal("#fff0c2", "#ffd36b", "#f0a030", "#b8681c"), "#030201", { vignette: 0.5 }),
    appearance: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural", seed: 21,
      core: { size: 1.05, sizeVariation: 0.8, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 78, glow: 8, atmospheric: 6, spark: 8 },
      glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.55, halo: 0.25, falloff: "Smooth", probability: 0.12 },
      depth: { enabled: true, amount: 0.6, layers: 0.5, perspective: 0.6, opacity: 0.6, brightness: 0.55, drift: 0.35 },
      accents: { glints: 0.25, flicker: 0.3, pulse: 0.2 },
      light: { rim: 0.2, hollow: 0.1, sheen: 0.4, sheenAngle: 20, sheenSpeed: 0.5, sheenWidth: 0.2 },
      color: { mode: "Original", intensity: 1, hue: 0.08, depthTint: 0.15, velocity: 0.25 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Emerald Orb", tag: "Rippling green sphere", swatch: ["#b7ee52", "#2c8a1e"], generator: "sphere",
    look: lookPatch(pal("#fbffb0", "#b7ee52", "#5fbf2a", "#2c8a1e"), "#020503", { vignette: 0.5 }),
    appearance: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Natural", seed: 31,
      core: { size: 0.95, sizeVariation: 0.55, brightness: 1.25, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 80, glow: 12, atmospheric: 4, spark: 4 },
      glow: { enabled: true, intensity: 0.95, radius: 3, softness: 0.4, halo: 0.25, falloff: "Exponential", probability: 0.15 },
      depth: { enabled: true, amount: 0.35, layers: 0.5, perspective: 0.4 },
      accents: { glints: 0.3, flicker: 0.2, pulse: 0.15 },
      light: { rim: 0.75, hollow: 0.5, sheen: 0.85, sheenAngle: 30, sheenSpeed: 0.6, sheenWidth: 0.12 },
      color: { mode: "Original", intensity: 1, hue: 0.05, depthTint: 0, velocity: 0.2 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Neon Ring", tag: "Glowing yellow torus", swatch: ["#f4ee3a", "#bfb312"], generator: "geo-torus",
    look: lookPatch(pal("#fffb8a", "#f4ee3a", "#e6dc1a", "#bfb312"), "#000000", { vignette: 0.45 }),
    appearance: {
      enabled: true, style: "Energy", quality: "High", distribution: "Balanced", seed: 41,
      core: { size: 0.75, sizeVariation: 0.35, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.35, opacityVariation: 0.25 },
      mix: { core: 88, glow: 8, atmospheric: 0, spark: 4 },
      glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.5, halo: 0.4, falloff: "Gaussian", probability: 0.2 },
      depth: { enabled: true, amount: 0.3, layers: 0.5, perspective: 0.3 },
      accents: { glints: 0.15, flicker: 0.15, pulse: 0.1 },
      light: { rim: 0.95, hollow: 0.8, sheen: 0.15, sheenAngle: 60, sheenSpeed: 0.4, sheenWidth: 0.3 },
      color: { mode: "Original", intensity: 1, hue: 0, depthTint: 0, velocity: 0.2 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Frost Crystal", tag: "Glittering blue crystal", swatch: ["#6fc6ff", "#ffffff"], generator: "geo-icosahedron",
    look: lookPatch(pal("#ffffff", "#bfe9ff", "#6fc6ff", "#3a9bff"), "#01060c", { vignette: 0.45 }),
    appearance: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Natural", seed: 51,
      core: { size: 0.85, sizeVariation: 0.7, brightness: 1, opacity: 1, sharpness: 1, brightnessVariation: 0.65, opacityVariation: 0.4 },
      mix: { core: 70, glow: 16, atmospheric: 6, spark: 8 },
      glow: { enabled: true, intensity: 0.9, radius: 3, softness: 0.5, halo: 0.3, falloff: "Smooth", probability: 0.2 },
      depth: { enabled: true, amount: 0.5, layers: 0.5, perspective: 0.5, drift: 0.3 },
      accents: { glints: 0.4, flicker: 0.5, pulse: 0.25 },
      light: { rim: 0.3, hollow: 0.3, sheen: 0.2, sheenAngle: 40, sheenSpeed: 0.5, sheenWidth: 0.25 },
      color: { mode: "Ice", intensity: 1.05, hue: 0.1, depthTint: 0.2, velocity: 0.3 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Ember Field", tag: "Drifting orange stars", swatch: ["#ff8a1f", "#ffd9a0"], generator: "dust-cloud",
    look: lookPatch(pal("#ffb347", "#ff8a1f", "#ffd9a0", "#e8610f"), "#0a0503", { vignette: 0.45 }),
    appearance: {
      enabled: true, style: "Starfield", quality: "Balanced", distribution: "Layered", seed: 61,
      core: { size: 1, sizeVariation: 0.8, brightness: 1, opacity: 1, sharpness: 0.9, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 84, glow: 4, atmospheric: 8, spark: 4 },
      glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.55, halo: 0.2, falloff: "Smooth", probability: 0.1 },
      depth: { enabled: true, amount: 0.9, layers: 0.45, perspective: 0.85, opacity: 0.8, brightness: 0.7, drift: 0.5 },
      accents: { glints: 0.3, flicker: 0.4, pulse: 0.2 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0, velocity: 0.15 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Frost Orb", tag: "White dust shell", swatch: ["#dbe9f5", "#ffffff"], generator: "sphere",
    look: lookPatch(pal("#ffffff", "#dbe9f5", "#9fb8d0"), "#01040a", { vignette: 0.5 }),
    appearance: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural", seed: 71,
      core: { size: 1.15, sizeVariation: 0.7, brightness: 1.3, opacity: 1, sharpness: 1, brightnessVariation: 0.6, opacityVariation: 0.45 },
      mix: { core: 93, glow: 3, atmospheric: 4, spark: 0 },
      glow: { enabled: true, intensity: 0.7, radius: 3, probability: 0.1, halo: 0.1 },
      depth: { enabled: true, amount: 0.5, layers: 0.5, perspective: 0.35, drift: 0.2 },
      accents: { glints: 0.1, flicker: 0, pulse: 0 },
      light: { rim: 0.9, hollow: 0.9, sheen: 0.6, sheenAngle: 200, sheenSpeed: 0.35, sheenWidth: 0.2 },
      color: { mode: "Ice", intensity: 1.05, hue: 0, depthTint: 0.1, velocity: 0.1 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  {
    name: "Ember Plasma", tag: "Flowing red-orange sun", swatch: ["#ff6a3a", "#ffe7a0"], generator: "space-sun",
    look: lookPatch(pal("#ffe7a0", "#ffb347", "#ff6a3a", "#d8244f"), "#0e0216", { vignette: 0.5 }),
    appearance: {
      enabled: true, style: "Energy", quality: "High", distribution: "Natural", seed: 81,
      core: { size: 0.8, sizeVariation: 0.5, brightness: 1, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 82, glow: 12, atmospheric: 4, spark: 2 },
      glow: { enabled: true, intensity: 1, radius: 3.2, softness: 0.5, halo: 0.3, falloff: "Smooth", probability: 0.18 },
      depth: { enabled: true, amount: 0.45, layers: 0.5, perspective: 0.3 },
      accents: { glints: 0.4, flicker: 0.3, pulse: 0.2 },
      light: { rim: 0.65, hollow: 0.45, sheen: 0.8, sheenAngle: 25, sheenSpeed: 0.9, sheenWidth: 0.14 },
      color: { mode: "Original", intensity: 1, hue: 0.06, depthTint: 0, velocity: 0.3 },
      form: { kind: "Dot" }, structure: { enabled: false },
    },
  },
  ...(["Gold Filament", "Neon Strands", "Sparkle Veil", "Fractal Lace", "Petal Outline", "Amber Mesh"] as const).map((recipe, i): AppearanceLook3D => {
    const r = structurePresets3D.find((p) => p.name === recipe)!;
    const colours = [
      pal("#ffe27a", "#f4b13c", "#ff8a4a", "#e8566a"), pal("#ff1fa0", "#ff63c0", "#ffd6f0", "#ffffff"), pal("#c8f6ff", "#a8f2ff", "#2fa8ff", "#143c9a"),
      pal("#fff1a6", "#ffc24a", "#c8661e", "#4a1c10"), pal("#ff1744", "#ff4d73", "#ffb3c8", "#ffffff"), pal("#ffe6a0", "#ff9a2a", "#8a3c12"),
    ][i];
    const bg = ["#020101", "#020001", "#05070b", "#010101", "#0a0207", "#010101"][i];
    return { name: `${recipe} Butterfly`, tag: `${r.tag}`, swatch: r.swatch, generator: "nature-butterfly", look: lookPatch(colours, bg, { vignette: 0.5 }), appearance: r.patch };
  }),
];
