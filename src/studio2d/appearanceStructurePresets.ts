import type { StudioPreset } from "./presets";
import { appearanceLooks } from "./appearancePresets";
import type { AppearancePatch } from "./appearanceTypes";

/* ------------------------------------------------------------------------------------------------
 * Structure recipes
 *
 * Appearance-only recipes built on the structure engine. They read the silhouette of whatever
 * formation is on screen, so they work on any shape: butterflies, letters, animals, logos,
 * imported SVGs, designer shapes, generators. Nothing here touches the shape, count or motion.
 *
 * Tip: recipes that rely on an interior (Mesh, Lace, Sparkle) also work on outline-only shapes,
 * because the engine closes the outline and fills it with synthesised points.
 * ---------------------------------------------------------------------------------------------- */

/** Same shape as the entries in appearancePresets.ts. */
export interface StructureRecipe {
  name: string;
  tag: string;
  swatch: [string, string];
  patch: AppearancePatch;
}

const RECIPE_BASE: AppearancePatch = {
  enabled: true,
  quality: "High",
  adaptive: true,
  light: { rim: 0, hollow: 0, sheen: 0 },
  trails: { enabled: false },
};

export const structurePresets: StructureRecipe[] = [
  {
    name: "Gold Filament", tag: "Flow strands · gold to ember", swatch: ["#ffe27a", "#e8566a"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Natural", seed: 12,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.6, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.55, opacityVariation: 0.4 },
      mix: { core: 92, glow: 4, atmospheric: 2, spark: 2 },
      glow: { enabled: true, intensity: 0.7, radius: 3, probability: 0.08, halo: 0.12 },
      depth: { enabled: true, amount: 0.3, layers: 0.5, perspective: 0.4, parallax: 0.3, opacity: 0.4, brightness: 0.4, drift: 0.15 },
      accents: { glints: 0.1, flicker: 0.1, pulse: 0.1, pointerGlints: 0.3 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0.1 },
      form: { kind: "Strand", share: 1, length: 1.5, width: 0.8, curl: 0.85, taper: 0.75, align: "Flow", glow: 0.3, size: 1 },
      structure: {
        enabled: true, detail: 0.6, shapeAware: true,
        edge: { glow: 0.55, width: 0.22, color: "#fff2b8", colorAmount: 0.4, serration: 0.35, serrationScale: 0.4, size: 0.1 },
        interior: { dim: 0.15, pattern: "Veins", scale: 0.5, strength: 0.7, angle: 20, warp: 0.6 },
        flow: { contour: 0.75, outward: 0.18, curl: 0.65, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.35, speed: 0.25, turbulence: 0.55, localize: 0.4 },
        ramp: { mode: "Axis", stops: ["#ffe27a", "#f4b13c", "#ff8a4a", "#e8566a"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.1, angle: 0, span: 0.8 },
        emission: { amount: 0.35, kind: "Wisp", reach: 0.35, speed: 0.4, curl: 0.6, size: 1, opacity: 0.7, count: 2 },
        fill: { amount: 0 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Neon Strands", tag: "Long strands · edge to core", swatch: ["#ff1fa0", "#ffffff"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Natural", seed: 22,
      core: { profile: "Auto", size: 0.75, sizeVariation: 0.5, brightness: 1.2, opacity: 1, sharpness: 1, brightnessVariation: 0.5, opacityVariation: 0.35 },
      mix: { core: 94, glow: 3, atmospheric: 0, spark: 3 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.1, halo: 0.18 },
      depth: { enabled: true, amount: 0.25, layers: 0.5, perspective: 0.3, parallax: 0.25, opacity: 0.3, brightness: 0.3, drift: 0.1 },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.1, pointerGlints: 0.3 },
      color: { mode: "Original", intensity: 1.1, hue: 0, depthTint: 0, velocity: 0.15 },
      form: { kind: "Strand", share: 1, length: 2.1, width: 0.7, curl: 1, taper: 0.8, align: "Flow", glow: 0.45, size: 1 },
      structure: {
        enabled: true, detail: 0.6, shapeAware: true,
        edge: { glow: 0.7, width: 0.3, color: "", colorAmount: 0.5, serration: 0.2, serrationScale: 0.5, size: 0.1 },
        interior: { dim: 0, pattern: "None", scale: 0.5, strength: 0.5, angle: 20, warp: 0.3 },
        flow: { contour: 1, outward: 0.35, curl: 0.35, swirl: 0.1, radial: 0, directional: 0, angle: 0, scale: 0.3, speed: 0.3, turbulence: 0.5, localize: 0.5 },
        ramp: { mode: "Edge to Core", stops: ["#ff1fa0", "#ff63c0", "#ffd6f0", "#ffffff"], blend: 1, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.9 },
        emission: { amount: 0.5, kind: "Wisp", reach: 0.5, speed: 0.45, curl: 0.7, size: 1.1, opacity: 0.7, count: 2 },
        fill: { amount: 0 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Sparkle Veil", tag: "Glass wing · edge light · veins", swatch: ["#9fefff", "#143c9a"],
    patch: {
      ...RECIPE_BASE,
      style: "Starfield", distribution: "Natural", seed: 32,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.75, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 90, glow: 6, atmospheric: 0, spark: 4 },
      glow: { enabled: true, intensity: 0.95, radius: 3.2, probability: 0.18, halo: 0.3 },
      depth: { enabled: true, amount: 0.35, layers: 0.5, perspective: 0.4, parallax: 0.3, opacity: 0.4, brightness: 0.4, drift: 0.2 },
      accents: { glints: 0.35, flicker: 0.45, pulse: 0.2, pointerGlints: 0.4 },
      color: { mode: "Original", intensity: 1, hue: 0.05, depthTint: 0, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, detail: 0.6, shapeAware: true,
        edge: { glow: 1, width: 0.12, color: "#c8f6ff", colorAmount: 0.7, serration: 0.15, serrationScale: 0.3, size: 0.3 },
        interior: { dim: 0.55, pattern: "Veins", scale: 0.6, strength: 0.6, angle: 20, warp: 0.6 },
        flow: { contour: 0.8, outward: 0.1, curl: 0.4, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.4, speed: 0.25, turbulence: 0.4, localize: 0.5 },
        ramp: { mode: "Edge to Core", stops: ["#a8f2ff", "#2fa8ff", "#143c9a"], blend: 0.85, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.7 },
        emission: { amount: 0.3, kind: "Dust", reach: 0.35, speed: 0.4, curl: 0.5, size: 1, opacity: 0.8, count: 2 },
        fill: { amount: 1.2, style: "Jitter", size: 1.3, brightness: 1.5, twinkle: 0.75, edgeFade: 0.25, angle: 20 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Fractal Lace", tag: "Lacy edge · radial fans", swatch: ["#fff1a6", "#c8661e"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Natural", seed: 42,
      core: { profile: "Auto", size: 0.7, sizeVariation: 0.7, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.7, opacityVariation: 0.5 },
      mix: { core: 94, glow: 4, atmospheric: 0, spark: 2 },
      glow: { enabled: true, intensity: 0.85, radius: 3, probability: 0.12, halo: 0.2 },
      depth: { enabled: true, amount: 0.3, layers: 0.5, perspective: 0.4, parallax: 0.3, opacity: 0.4, brightness: 0.4, drift: 0.15 },
      accents: { glints: 0.2, flicker: 0.2, pulse: 0.1, pointerGlints: 0.3 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0.1 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, detail: 0.7, shapeAware: true,
        edge: { glow: 1, width: 0.28, color: "#fff0a0", colorAmount: 0.5, serration: 0.9, serrationScale: 0.35, size: 0.35 },
        interior: { dim: 0.3, pattern: "Radial Fans", scale: 0.6, strength: 0.8, angle: 20, warp: 0.4 },
        flow: { contour: 0.7, outward: 0.25, curl: 0.3, swirl: 0, radial: 0.2, directional: 0, angle: 0, scale: 0.4, speed: 0.2, turbulence: 0.4, localize: 0.5 },
        ramp: { mode: "Edge to Core", stops: ["#fff1a6", "#ffc24a", "#c8661e", "#4a1c10"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.08, angle: 0, span: 0.85 },
        emission: { amount: 0.3, kind: "Spark", reach: 0.3, speed: 0.4, curl: 0.3, size: 0.9, opacity: 0.8, count: 2 },
        fill: { amount: 1.6, style: "Polar", size: 1.2, brightness: 1.3, twinkle: 0.3, edgeFade: 0.3, angle: 20 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Petal Outline", tag: "Confetti petals · ambient motes", swatch: ["#ff1744", "#ffb3c8"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Natural", seed: 52,
      core: { profile: "Auto", size: 0.9, sizeVariation: 0.7, brightness: 1.1, opacity: 1, sharpness: 1, brightnessVariation: 0.6, opacityVariation: 0.4 },
      mix: { core: 80, glow: 12, atmospheric: 6, spark: 2 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.12, halo: 0.2 },
      depth: { enabled: true, amount: 0.45, layers: 0.5, perspective: 0.5, parallax: 0.4, opacity: 0.5, brightness: 0.5, drift: 0.3 },
      accents: { glints: 0.3, flicker: 0.3, pulse: 0.2, pointerGlints: 0.4 },
      color: { mode: "Original", intensity: 1.05, hue: 0.05, depthTint: 0, velocity: 0.1 },
      form: { kind: "Petal", share: 0.9, length: 1, width: 0.9, curl: 0.5, taper: 0.5, aspect: 0.5, spin: 0.8, align: "Random", glow: 0.3, size: 0.8 },
      structure: {
        enabled: true, detail: 0.6, shapeAware: true,
        edge: { glow: 0.25, width: 0.15, color: "", colorAmount: 0.5, serration: 0, serrationScale: 0.5, size: 0.15 },
        interior: { dim: 0, pattern: "None", scale: 0.5, strength: 0.5, angle: 20, warp: 0.3 },
        flow: { contour: 0.7, outward: 0.3, curl: 0.5, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.4, speed: 0.3, turbulence: 0.5, localize: 0.4 },
        ramp: { mode: "Noise", stops: ["#ff1744", "#ff4d73", "#ffb3c8", "#ffffff"], blend: 0.9, shift: 0, scale: 1.4, speed: 0.1, variation: 0.3, angle: 0, span: 0.8 },
        emission: { amount: 0.85, kind: "Petal", reach: 0.9, speed: 0.5, curl: 0.8, size: 1.1, opacity: 0.85, count: 3 },
        fill: { amount: 0 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Amber Mesh", tag: "Dot lattice · rim light", swatch: ["#ffe6a0", "#8a3c12"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Uniform", seed: 62,
      core: { profile: "Auto", size: 0.8, sizeVariation: 0.3, brightness: 1.15, opacity: 1, sharpness: 1, brightnessVariation: 0.35, opacityVariation: 0.25 },
      mix: { core: 98, glow: 2, atmospheric: 0, spark: 0 },
      glow: { enabled: true, intensity: 0.8, radius: 3, probability: 0.06, halo: 0.15 },
      depth: { enabled: false },
      accents: { glints: 0.15, flicker: 0.1, pulse: 0.05, pointerGlints: 0.3 },
      light: { rim: 0, hollow: 0, sheen: 0.3, sheenAngle: 35, sheenSpeed: 0.4, sheenWidth: 0.2 },
      color: { mode: "Original", intensity: 1.05, hue: 0, depthTint: 0, velocity: 0 },
      form: { kind: "Dot" },
      structure: {
        enabled: true, detail: 0.7, shapeAware: true,
        edge: { glow: 1, width: 0.16, color: "#fff0b8", colorAmount: 0.55, serration: 0.1, serrationScale: 0.2, size: 0.3 },
        interior: { dim: 0.2, pattern: "Hex Mesh", scale: 0.3, strength: 0.6, angle: 20, warp: 0.1 },
        flow: { contour: 0.8, outward: 0.1, curl: 0.3, swirl: 0, radial: 0, directional: 0, angle: 0, scale: 0.4, speed: 0.2, turbulence: 0.3, localize: 0.5 },
        ramp: { mode: "Edge to Core", stops: ["#ffe6a0", "#ff9a2a", "#8a3c12"], blend: 0.9, shift: 0, scale: 1, speed: 0, variation: 0.06, angle: 0, span: 0.9 },
        emission: { amount: 0, kind: "Dust", reach: 0.3, speed: 0.4, curl: 0.4, size: 1, opacity: 0.8, count: 1 },
        fill: { amount: 1.3, style: "Hex", size: 1.25, brightness: 1.5, twinkle: 0.25, edgeFade: 0.35, angle: 20 },
        anim: { waveMode: "Off", revealMode: "Off" },
      },
    },
  },
  {
    name: "Pulse Reveal", tag: "Assemble · dissolve · waves", swatch: ["#bfe8ff", "#ff9bd2"],
    patch: {
      ...RECIPE_BASE,
      style: "Luminous", distribution: "Natural", seed: 72,
      form: { kind: "Dot" },
      structure: {
        enabled: true, detail: 0.55, shapeAware: true,
        edge: { glow: 0.6, width: 0.18, color: "", colorAmount: 0.5, serration: 0, serrationScale: 0.5, size: 0.2 },
        interior: { dim: 0.2, pattern: "Contours", scale: 0.5, strength: 0.35, angle: 20, warp: 0.4 },
        ramp: { mode: "Edge to Core", stops: ["#ff9bd2", "#bfe8ff", "#ffffff"], blend: 0.8, shift: 0, scale: 1, speed: 0.05, variation: 0.08, angle: 0, span: 0.9 },
        emission: { amount: 0.2, kind: "Dust", reach: 0.4, speed: 0.4, curl: 0.5, size: 1, opacity: 0.7, count: 1 },
        fill: { amount: 0 },
        anim: { waveMode: "Contour", waveStrength: 0.6, waveSpeed: 0.5, waveWidth: 0.12, waveCycles: 2, revealMode: "Edge In", revealTime: 4, revealHold: 2.5, revealSoft: 0.25, angle: 0 },
      },
    },
  },
];

/* ------------------------------------------------------------------------------------------------
 * Scene looks: the six butterfly references as complete scenes (library shape "butterfly").
 * Every look is the recipe above plus a palette, backdrop and a calm shape lock, so the butterfly
 * stays recognisable. Use the matching recipe on any other shape to get the same style there.
 * ---------------------------------------------------------------------------------------------- */

const recipe = (name: string): AppearancePatch => structurePresets.find((entry) => entry.name === name)!.patch;
const LOOK_SCENE = { backgroundMode: "Solid" as const, ambientLight: 0, trails: false, motion: "Off" as const, opacity: 1, glow: 0, preserveSvgColors: false };

export const structureLooks: StudioPreset[] = [
  {
    name: "Gold Filament Butterfly", tag: "Look · fibrous gold wings", color: "#f4b13c", accent: "#ffe27a", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 6500, size: 1.8, backgroundColor: "#020101", palette: ["#ffe27a", "#f4b13c", "#ff8a4a", "#e8566a"] },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.9, amount: 0.3, maxDisplacement: 6, variation: 0.6, independence: 0.5, speed: 0.6 },
      fx: { bloom: 0.12 },
      backdrop: { vignette: 0.5, grain: 0.06 },
      appearance: recipe("Gold Filament"),
    },
  },
  {
    name: "Neon Strand Butterfly", tag: "Look · pink strands to white core", color: "#ff1fa0", accent: "#ffffff", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 7000, size: 1.7, backgroundColor: "#020001", palette: ["#ff1fa0", "#ff63c0", "#ffd6f0", "#ffffff"] },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.88, amount: 0.35, maxDisplacement: 7, variation: 0.6, independence: 0.5, speed: 0.7 },
      fx: { bloom: 0.15 },
      backdrop: { vignette: 0.55, grain: 0.06 },
      appearance: recipe("Neon Strands"),
    },
  },
  {
    name: "Sparkle Veil Butterfly", tag: "Look · glass wings, cyan edge light", color: "#2fa8ff", accent: "#c8f6ff", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 4200, size: 1.8, backgroundColor: "#05070b", palette: ["#c8f6ff", "#a8f2ff", "#2fa8ff", "#143c9a"] },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.9, amount: 0.3, maxDisplacement: 5, variation: 0.7, independence: 0.6, speed: 0.7 },
      fx: { bloom: 0.2 },
      backdrop: { vignette: 0.5, grain: 0.05 },
      appearance: recipe("Sparkle Veil"),
    },
  },
  {
    name: "Fractal Lace Butterfly", tag: "Look · amber lace wings", color: "#ffc24a", accent: "#fff1a6", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 7500, size: 1.6, backgroundColor: "#010101", palette: ["#fff1a6", "#ffc24a", "#c8661e", "#4a1c10"] },
    studio: {
      shapeLock: { enabled: true, style: "Surface Ripple", strength: 0.9, amount: 0.3, ripple: 0.4, maxDisplacement: 6, variation: 0.5, independence: 0.4, speed: 0.6 },
      fx: { bloom: 0.2 },
      backdrop: { vignette: 0.45, grain: 0.04 },
      appearance: recipe("Fractal Lace"),
    },
  },
  {
    name: "Petal Butterfly", tag: "Look · red petals on a dark field", color: "#ff1744", accent: "#ffb3c8", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 1800, size: 2.6, backgroundColor: "#0a0207", palette: ["#ff1744", "#ff4d73", "#ffb3c8", "#ffffff"] },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.85, amount: 0.45, maxDisplacement: 8, variation: 0.8, independence: 0.8, speed: 0.6 },
      fx: { dust: { enabled: true, amount: 0.5, drift: 0.4 }, bokeh: 0.12 },
      backdrop: { vignette: 0.45, grain: 0.05 },
      appearance: recipe("Petal Outline"),
    },
  },
  {
    name: "Amber Mesh Butterfly", tag: "Look · lattice wings with rim light", color: "#ff9a2a", accent: "#ffe6a0", shape: "butterfly", replaceStudio: true,
    settings: { ...LOOK_SCENE, count: 5500, size: 1.4, backgroundColor: "#010101", palette: ["#ffe6a0", "#ff9a2a", "#8a3c12"] },
    studio: {
      shapeLock: { enabled: true, style: "Gentle Float", strength: 0.92, amount: 0.25, maxDisplacement: 5, variation: 0.5, independence: 0.4, speed: 0.5 },
      fx: { bloom: 0.18 },
      backdrop: { vignette: 0.45, grain: 0.04 },
      appearance: recipe("Amber Mesh"),
    },
  },
];

/**
 * Scene looks join the shared list (used by the Appear tab and the Presets tab) when this module loads.
 * It runs before the app builds its preset list, so no other file has to change.
 */
for (const look of structureLooks) {
  if (!appearanceLooks.some((entry) => entry.name === look.name)) appearanceLooks.push(look);
}
