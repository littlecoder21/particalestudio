import type { StudioPreset } from "./presets";
import type { AppearancePatch } from "./appearanceTypes";

/* ------------------------------------------------------------------------------------------------
 * 1. Appearance presets
 *
 * These only change the appearance group. They never touch the shape, particle count, physics,
 * motion, interaction, shape lock, light, FX or backdrop, so you can try them on any formation.
 * ---------------------------------------------------------------------------------------------- */

export interface AppearancePreset {
  name: string;
  tag: string;
  /** Two swatch colours for the preset tile. */
  swatch: [string, string];
  patch: AppearancePatch;
}

export const appearancePresets: AppearancePreset[] = [
  {
    name: "Pure Dust", tag: "Fine · crisp · dense", swatch: ["#f2f6fa", "#8ea3b0"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1, sizeVariation: 0.75, brightness: 1.1, opacity: 0.95, sharpness: 1, brightnessVariation: 0.65, opacityVariation: 0.5, microScale: 1 },
      mix: { core: 94, glow: 0, atmospheric: 6, spark: 0 },
      glow: { enabled: true, intensity: 0.5, probability: 0.06, halo: 0 },
      depth: { enabled: true, amount: 0.35, layers: 0.5, parallax: 0.3, opacity: 0.5, brightness: 0.45, drift: 0.2 },
      trails: { enabled: false },
      accents: { glints: 0.1, flicker: 0, pulse: 0, pointerGlints: 0.2 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0, depthTint: 0.15, velocity: 0.1 },
    },
  },
  {
    name: "Arctic Light", tag: "White & cool cyan", swatch: ["#ffffff", "#6fd0ff"],
    patch: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1, sizeVariation: 0.55, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 82, glow: 12, atmospheric: 4, spark: 2 },
      glow: { enabled: true, intensity: 0.85, radius: 3, softness: 0.55, halo: 0.2, falloff: "Smooth", probability: 0.3 },
      depth: { enabled: true, amount: 0.4, layers: 0.5, parallax: 0.35 },
      trails: { enabled: false },
      accents: { glints: 0.3, flicker: 0.2, pulse: 0.1, pointerGlints: 0.3 },
      light: { rim: 0.2, hollow: 0, sheen: 0 },
      color: { mode: "Ice", intensity: 1.05, hue: 0.12, depthTint: 0.25, velocity: 0.2 },
    },
  },
  {
    name: "Deep Space", tag: "Layers · sparse accents", swatch: ["#cfd8ff", "#5b6bd6"],
    patch: {
      enabled: true, style: "Starfield", quality: "Balanced", distribution: "Layered",
      core: { profile: "Auto", size: 1, sizeVariation: 0.7, brightness: 1, opacity: 1, sharpness: 0.9, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 86, glow: 3, atmospheric: 8, spark: 3 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.15, halo: 0.15 },
      depth: { enabled: true, amount: 0.85, layers: 0.4, perspective: 0.8, parallax: 0.7, opacity: 0.8, brightness: 0.7, drift: 0.4 },
      trails: { enabled: false },
      accents: { glints: 0.35, flicker: 0.3, pulse: 0.1, pointerGlints: 0.3 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.35, velocity: 0.1 },
    },
  },
  {
    name: "Aurora Dust", tag: "Cool hues · soft glow", swatch: ["#7dffd0", "#7a8cff"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "Balanced", distribution: "Clustered",
      core: { profile: "Auto", size: 1.1, sizeVariation: 0.7, brightness: 1.05, opacity: 0.95, sharpness: 0.85, brightnessVariation: 0.6, opacityVariation: 0.45 },
      mix: { core: 70, glow: 20, atmospheric: 10, spark: 0 },
      glow: { enabled: true, intensity: 0.8, radius: 4, softness: 0.85, halo: 0.2, falloff: "Gaussian", probability: 0.25 },
      depth: { enabled: true, amount: 0.5, layers: 0.5, parallax: 0.4, drift: 0.35 },
      trails: { enabled: false },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.25, pointerGlints: 0.2 },
      light: { rim: 0, hollow: 0, sheen: 0.25, sheenAngle: 20, sheenSpeed: 0.4, sheenWidth: 0.3 },
      color: { mode: "Original", intensity: 1, hue: 0.55, depthTint: 0.35, velocity: 0.15 },
    },
  },
  {
    name: "Stellar", tag: "Sharp · rare bright stars", swatch: ["#ffffff", "#ffe2a0"],
    patch: {
      enabled: true, style: "Luminous", quality: "High", distribution: "Sparse",
      core: { profile: "Auto", size: 0.9, sizeVariation: 0.8, brightness: 1, opacity: 1, sharpness: 1, brightnessVariation: 0.8, opacityVariation: 0.5 },
      mix: { core: 88, glow: 4, atmospheric: 2, spark: 6 },
      glow: { enabled: true, intensity: 1.1, radius: 3.2, probability: 0.2, halo: 0.25 },
      depth: { enabled: true, amount: 0.5, layers: 0.45, parallax: 0.4 },
      trails: { enabled: false },
      accents: { glints: 0.6, flicker: 0.35, pulse: 0.2, pointerGlints: 0.5 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.1, velocity: 0.2 },
    },
  },
  {
    name: "Ghost Particles", tag: "Faint · slow · soft", swatch: ["#c8d4e0", "#6a7a8c"],
    patch: {
      enabled: true, style: "Soft", quality: "Balanced", distribution: "Gaussian",
      core: { profile: "Auto", size: 1, sizeVariation: 0.7, brightness: 0.85, opacity: 0.6, sharpness: 0.2, brightnessVariation: 0.6, opacityVariation: 0.6 },
      mix: { core: 60, glow: 0, atmospheric: 40, spark: 0 },
      glow: { enabled: false },
      depth: { enabled: true, amount: 0.7, layers: 0.4, parallax: 0.3, opacity: 0.8, brightness: 0.6, drift: 0.6 },
      trails: { enabled: false },
      accents: { glints: 0, flicker: 0, pulse: 0.05, pointerGlints: 0 },
      light: { rim: 0, hollow: 0, sheen: 0 },
      color: { mode: "Original", intensity: 0.9, hue: 0, depthTint: 0.3, velocity: 0 },
    },
  },
  {
    name: "Crystal Energy", tag: "Bright cores · cyan light", swatch: ["#eaffff", "#2fc8ff"],
    patch: {
      enabled: true, style: "Energy", quality: "High", distribution: "Balanced",
      core: { profile: "Auto", size: 1, sizeVariation: 0.5, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.3 },
      mix: { core: 70, glow: 22, atmospheric: 2, spark: 6 },
      glow: { enabled: true, intensity: 1.2, radius: 3.6, softness: 0.4, halo: 0.35, falloff: "Exponential", probability: 0.6 },
      depth: { enabled: true, amount: 0.4, layers: 0.5, parallax: 0.35 },
      trails: { enabled: false },
      accents: { glints: 0.5, flicker: 0.35, pulse: 0.3, pointerGlints: 0.5 },
      light: { rim: 0.3, hollow: 0, sheen: 0.45, sheenAngle: 35, sheenSpeed: 0.6, sheenWidth: 0.18 },
      color: { mode: "Ice", intensity: 1.15, hue: 0.1, depthTint: 0.2, velocity: 0.45 },
    },
  },
  {
    name: "Cinematic Dust", tag: "Near · mid · far layers", swatch: ["#ffe9c4", "#7a8ca8"],
    patch: {
      enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural",
      core: { profile: "Auto", size: 1.05, sizeVariation: 0.8, brightness: 1.05, opacity: 0.95, sharpness: 0.95, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 76, glow: 8, atmospheric: 12, spark: 4 },
      glow: { enabled: true, intensity: 0.9, radius: 3.4, softness: 0.6, halo: 0.2, probability: 0.2 },
      depth: { enabled: true, amount: 0.75, layers: 0.45, perspective: 0.7, parallax: 0.6, opacity: 0.75, brightness: 0.6, drift: 0.35 },
      trails: { enabled: false },
      accents: { glints: 0.3, flicker: 0.15, pulse: 0.1, pointerGlints: 0.35 },
      light: { rim: 0.1, hollow: 0, sheen: 0.2 },
      color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0.3, velocity: 0.15 },
    },
  },
];

/* ------------------------------------------------------------------------------------------------
 * 2. Image looks
 *
 * Complete scenes (formation + colours + motion + appearance) modelled on a set of reference
 * images. Choosing one replaces the current scene, like the other scene presets. They use the
 * built-in human / ribbon / orb shapes and the Dust Shell / Ring Shell generators.
 * ---------------------------------------------------------------------------------------------- */

const LOOK_BASE = { backgroundMode: "Solid" as const, ambientLight: 0, trails: false, motion: "Off" as const, opacity: 1, glow: 0, preserveSvgColors: false, size: 2 };

export const appearanceLooks: StudioPreset[] = [
  {
    name: "Dust Figure", tag: "Look · figure made of dust", color: "#eef4f8", accent: "#8ea3b0", shape: "human", replaceStudio: true,
    settings: {
      ...LOOK_BASE, count: 6000, size: 2, backgroundMode: "Gradient", backgroundColor: "#06141c", backgroundAccent: "#0d2c3b",
      palette: ["#f2f6f9", "#c3d2dc", "#8ea3b0", "#667c8b"],
    },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.9, amount: 0.35, maxDisplacement: 5, variation: 0.7, independence: 0.7, speed: 0.7 },
      fx: { dust: { enabled: true, amount: 0.3, drift: 0.3 }, bokeh: 0.04 },
      backdrop: { kind: "Haze", intensity: 0.3, colorA: "#1b4455", vignette: 0.55, grain: 0.1, stars: 0 },
      appearance: {
        enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural", seed: 11,
        core: { size: 1, sizeVariation: 0.85, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.75, opacityVariation: 0.55 },
        mix: { core: 90, glow: 2, atmospheric: 8, spark: 0 },
        glow: { enabled: true, intensity: 0.6, radius: 3, probability: 0.1, halo: 0 },
        depth: { enabled: true, amount: 0.55, layers: 0.5, perspective: 0.6, parallax: 0.5, opacity: 0.6, brightness: 0.6, drift: 0.3 },
        accents: { glints: 0.15, flicker: 0, pulse: 0, pointerGlints: 0.4 },
        light: { rim: 0.2, hollow: 0, sheen: 0.35, sheenAngle: 115, sheenSpeed: 0.3, sheenWidth: 0.3 },
        color: { mode: "Original", intensity: 1, hue: 0, depthTint: 0.3, velocity: 0.1 },
      },
    },
  },
  {
    name: "Gold Veil", tag: "Look · glittering silk", color: "#ffc24a", accent: "#fff0c2", shape: "ribbon", replaceStudio: true,
    settings: {
      ...LOOK_BASE, count: 7000, size: 2, backgroundColor: "#030201",
      palette: ["#fff0c2", "#ffd36b", "#f0a030", "#b8681c"],
    },
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.8, amount: 0.45, ripple: 0.6, maxDisplacement: 12, variation: 0.6, independence: 0.4, speed: 0.8 },
      fx: { bokeh: 0.1, bloom: 0.12 },
      backdrop: { kind: "None", vignette: 0.5, grain: 0.08 },
      appearance: {
        enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural", seed: 21,
        core: { size: 1.05, sizeVariation: 0.8, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
        mix: { core: 78, glow: 8, atmospheric: 6, spark: 8 },
        glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.55, halo: 0.25, falloff: "Smooth", probability: 0.12 },
        depth: { enabled: true, amount: 0.6, layers: 0.5, perspective: 0.6, parallax: 0.5, opacity: 0.6, brightness: 0.55, drift: 0.35 },
        accents: { glints: 0.25, flicker: 0.3, pulse: 0.2, pointerGlints: 0.4 },
        light: { rim: 0.2, hollow: 0.1, sheen: 0.4, sheenAngle: 20, sheenSpeed: 0.5, sheenWidth: 0.2 },
        color: { mode: "Original", intensity: 1, hue: 0.08, depthTint: 0.15, velocity: 0.25 },
      },
    },
  },
  {
    name: "Emerald Orb", tag: "Look · rippling green sphere", color: "#b7ee52", accent: "#fbffb0", settings: {
      ...LOOK_BASE, count: 8000, size: 2, emitter: "Circle", generator: "Ring Shell", spread: 82, backgroundColor: "#020503",
      palette: ["#fbffb0", "#b7ee52", "#5fbf2a", "#2c8a1e"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.85, amount: 0.5, ripple: 0.55, maxDisplacement: 10, variation: 0.5, independence: 0.3, speed: 0.8 },
      fx: { bloom: 0.22 },
      backdrop: { kind: "None", vignette: 0.5 },
      appearance: {
        enabled: true, style: "Luminous", quality: "High", distribution: "Natural", seed: 31,
        core: { size: 0.95, sizeVariation: 0.55, brightness: 1.25, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
        mix: { core: 80, glow: 12, atmospheric: 4, spark: 4 },
        glow: { enabled: true, intensity: 0.95, radius: 3, softness: 0.4, halo: 0.25, falloff: "Exponential", probability: 0.15 },
        depth: { enabled: true, amount: 0.35, layers: 0.5, parallax: 0.3 },
        accents: { glints: 0.3, flicker: 0.2, pulse: 0.15, pointerGlints: 0.4 },
        light: { rim: 0.75, hollow: 0.5, sheen: 0.85, sheenAngle: 30, sheenSpeed: 0.6, sheenWidth: 0.12 },
        color: { mode: "Original", intensity: 1, hue: 0.05, depthTint: 0, velocity: 0.2 },
      },
    },
  },
  {
    name: "Neon Orb", tag: "Look · glowing yellow shell", color: "#f4ee3a", accent: "#fffb8a", settings: {
      ...LOOK_BASE, count: 9000, size: 1.8, emitter: "Circle", generator: "Ring Shell", spread: 82, backgroundColor: "#000000",
      palette: ["#fffb8a", "#f4ee3a", "#e6dc1a", "#bfb312"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.85, amount: 0.4, ripple: 0.7, maxDisplacement: 14, variation: 0.4, independence: 0.25, speed: 0.7 },
      fx: { bloom: 0.35 },
      backdrop: { kind: "None", vignette: 0.45 },
      appearance: {
        enabled: true, style: "Energy", quality: "High", distribution: "Balanced", seed: 41,
        core: { size: 0.75, sizeVariation: 0.35, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.35, opacityVariation: 0.25 },
        mix: { core: 88, glow: 8, atmospheric: 0, spark: 4 },
        glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.5, halo: 0.4, falloff: "Gaussian", probability: 0.2 },
        depth: { enabled: true, amount: 0.3, layers: 0.5, parallax: 0.25 },
        accents: { glints: 0.15, flicker: 0.15, pulse: 0.1, pointerGlints: 0.3 },
        light: { rim: 0.95, hollow: 0.8, sheen: 0.15, sheenAngle: 60, sheenSpeed: 0.4, sheenWidth: 0.3 },
        color: { mode: "Original", intensity: 1, hue: 0, depthTint: 0, velocity: 0.2 },
      },
    },
  },
  {
    name: "Frost Crystal", tag: "Look · glittering blue sphere", color: "#6fc6ff", accent: "#ffffff", settings: {
      ...LOOK_BASE, count: 6500, size: 2.4, emitter: "Circle", generator: "Dust Shell", spread: 82, backgroundColor: "#01060c",
      palette: ["#ffffff", "#bfe9ff", "#6fc6ff", "#3a9bff"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.88, amount: 0.5, maxDisplacement: 7, variation: 0.7, independence: 0.7, speed: 0.8 },
      fx: { bloom: 0.2 },
      backdrop: { kind: "None", vignette: 0.45 },
      appearance: {
        enabled: true, style: "Luminous", quality: "High", distribution: "Natural", seed: 51,
        core: { size: 0.85, sizeVariation: 0.7, brightness: 1.0, opacity: 1, sharpness: 1, brightnessVariation: 0.65, opacityVariation: 0.4 },
        mix: { core: 70, glow: 16, atmospheric: 6, spark: 8 },
        glow: { enabled: true, intensity: 0.9, radius: 3, softness: 0.5, halo: 0.3, falloff: "Smooth", probability: 0.2 },
        depth: { enabled: true, amount: 0.5, layers: 0.5, parallax: 0.4, drift: 0.3 },
        accents: { glints: 0.4, flicker: 0.5, pulse: 0.25, pointerGlints: 0.5 },
        light: { rim: 0.3, hollow: 0.3, sheen: 0.2, sheenAngle: 40, sheenSpeed: 0.5, sheenWidth: 0.25 },
        color: { mode: "Ice", intensity: 1.05, hue: 0.1, depthTint: 0.2, velocity: 0.3 },
      },
    },
  },
  {
    name: "Ember Field", tag: "Look · drifting orange stars", color: "#ff8a1f", accent: "#ffd9a0", settings: {
      ...LOOK_BASE, count: 5000, size: 2.2, emitter: "Circle", generator: "Stippling", spread: 100, backgroundMode: "Gradient", backgroundColor: "#0a0503", backgroundAccent: "#160a05",
      palette: ["#ffb347", "#ff8a1f", "#ffd9a0", "#e8610f"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.75, amount: 0.9, maxDisplacement: 20, variation: 0.8, independence: 0.8, speed: 0.5 },
      fx: { bokeh: 0.08 },
      backdrop: { kind: "None", vignette: 0.45 },
      appearance: {
        enabled: true, style: "Starfield", quality: "Balanced", distribution: "Layered", seed: 61,
        core: { size: 1, sizeVariation: 0.8, brightness: 1, opacity: 1, sharpness: 0.9, brightnessVariation: 0.7, opacityVariation: 0.5 },
        mix: { core: 84, glow: 4, atmospheric: 8, spark: 4 },
        glow: { enabled: true, intensity: 0.9, radius: 3.2, softness: 0.55, halo: 0.2, falloff: "Smooth", probability: 0.1 },
        depth: { enabled: true, amount: 0.9, layers: 0.45, perspective: 0.85, parallax: 0.8, opacity: 0.8, brightness: 0.7, drift: 0.5 },
        accents: { glints: 0.3, flicker: 0.4, pulse: 0.2, pointerGlints: 0.5 },
        light: { rim: 0, hollow: 0, sheen: 0 },
        color: { mode: "Original", intensity: 1, hue: 0.1, depthTint: 0, velocity: 0.15 },
      },
    },
  },
  {
    name: "Frost Orb", tag: "Look · white dust shell", color: "#dbe9f5", accent: "#ffffff", settings: {
      ...LOOK_BASE, count: 9000, size: 1.6, emitter: "Circle", generator: "Dust Shell", spread: 82, backgroundMode: "Gradient", backgroundColor: "#01040a", backgroundAccent: "#03101f",
      palette: ["#ffffff", "#dbe9f5", "#9fb8d0"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.85, amount: 0.4, ripple: 0.5, maxDisplacement: 12, variation: 0.5, independence: 0.5, speed: 0.5 },
      backdrop: { kind: "None", vignette: 0.5, grain: 0.08 },
      appearance: {
        enabled: true, style: "Fine Dust", quality: "High", distribution: "Natural", seed: 71,
        core: { size: 1.15, sizeVariation: 0.7, brightness: 1.3, opacity: 1, sharpness: 1, brightnessVariation: 0.6, opacityVariation: 0.45 },
        mix: { core: 93, glow: 3, atmospheric: 4, spark: 0 },
        glow: { enabled: true, intensity: 0.7, radius: 3, probability: 0.1, halo: 0.1 },
        depth: { enabled: true, amount: 0.5, layers: 0.5, parallax: 0.35, drift: 0.2 },
        accents: { glints: 0.1, flicker: 0, pulse: 0, pointerGlints: 0.3 },
        light: { rim: 0.9, hollow: 0.9, sheen: 0.6, sheenAngle: 200, sheenSpeed: 0.35, sheenWidth: 0.2 },
        color: { mode: "Ice", intensity: 1.05, hue: 0, depthTint: 0.1, velocity: 0.1 },
      },
    },
  },
  {
    name: "Ember Plasma", tag: "Look · flowing red-orange sphere", color: "#ff6a3a", accent: "#ffe7a0", settings: {
      ...LOOK_BASE, count: 8000, size: 1.8, emitter: "Circle", generator: "Ring Shell", spread: 82, backgroundMode: "Gradient", backgroundColor: "#0e0216", backgroundAccent: "#220426",
      palette: ["#ffe7a0", "#ffb347", "#ff6a3a", "#d8244f"],
    }, replaceStudio: true,
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.75, amount: 0.7, ripple: 0.85, maxDisplacement: 22, variation: 0.6, independence: 0.3, speed: 1.1 },
      fx: { bloom: 0.3 },
      backdrop: { kind: "None", vignette: 0.5 },
      appearance: {
        enabled: true, style: "Energy", quality: "High", distribution: "Natural", seed: 81,
        core: { size: 0.8, sizeVariation: 0.5, brightness: 1.0, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
        mix: { core: 82, glow: 12, atmospheric: 4, spark: 2 },
        glow: { enabled: true, intensity: 1, radius: 3.2, softness: 0.5, halo: 0.3, falloff: "Smooth", probability: 0.18 },
        depth: { enabled: true, amount: 0.45, layers: 0.5, parallax: 0.3 },
        accents: { glints: 0.4, flicker: 0.3, pulse: 0.2, pointerGlints: 0.4 },
        light: { rim: 0.65, hollow: 0.45, sheen: 0.8, sheenAngle: 25, sheenSpeed: 0.9, sheenWidth: 0.14 },
        color: { mode: "Original", intensity: 1, hue: 0.06, depthTint: 0, velocity: 0.3 },
      },
    },
  },
];
