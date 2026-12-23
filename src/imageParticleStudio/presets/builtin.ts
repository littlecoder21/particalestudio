/**
 * The built-in preset library: complete looks in ten categories (the Emission ones come first: a clean image with a live particle stream). Every preset is plain data (see presetTypes) that goes
 * through the same applyPreset path as user presets, so each one is tested by loading it into a project and rendering it.
 */
import type { Emitter } from "../core/types";
import type { Preset, PresetCategory, PresetPatch } from "./presetTypes";

const DARK = { mode: "solid", color: "#06080d", color2: "#151b2b" } as const;
const NIGHT = { mode: "gradient", color: "#05060a", color2: "#1b2438" } as const;
const PAPER = { mode: "solid", color: "#f3f2ed", color2: "#d9d7ce" } as const;
const LEFT = { amount: 0.85, angle: Math.PI, spread: 0.6, start: 0.5, edgeBias: 0.7, noise: 0.6, fade: 0.6, distance: 1.1 };
const RIGHT = { ...LEFT, angle: 0 };
/** Shared settings of the animated dispersion looks. */
const LIVING = { amount: 0.85, spread: 0.6, edgeBias: 0.7, noise: 0.6, fade: 0.6, distance: 1.1, animate: true };
const WHITE = { mode: "solid", color: "#ffffff", color2: "#eceae4" } as const;
const dense = (count: number, extra: PresetPatch["sampling"] = {}): PresetPatch["sampling"] => ({
  count, placement: { uniform: 0, random: 0, poisson: 0.4, organic: 0.6 }, importance: { base: 0.25, adaptive: 0.6, edge: 0.6, brightness: 0, color: 0.1, detail: 0.6 }, randomness: 0.7, minSize: 0.5, maxSize: 1.4, ...extra,
});
const intro = (duration = 6): PresetPatch["timeline"] => ({ duration, loop: "loop", tracks: [{ target: "formation.progress", keys: [[0, 0], [duration * 0.42, 1, "outCubic"], [duration * 0.7, 1], [duration, 0, "inOutCubic"]] }] });

/** An emitter that is switched on; everything not listed keeps the defaults (core/defaults.ts, defaultEmitter). */
const emit = (e: Partial<Emitter>): Partial<Emitter> => ({ enabled: true, ...e });
const UP = Math.PI / 2, DOWN = (3 * Math.PI) / 2;

const make = (id: string, name: string, category: PresetCategory, description: string, swatch: [string, string], patch: PresetPatch): Preset => ({ id, name, category, description, swatch, patch });

export const BUILTIN_PRESETS: Preset[] = [
  /* ───────────── Emission: the image stays clean, particles stream out of it forever ───────────── */
  make("dust-drift-left", "Dust Drift", "Emission", "The portrait stays intact while dust lifts off its left edge, drifts away, grows thin and fades — endlessly.", ["#8fb3ff", "#1c2a4a"], {
    sampling: dense(260_000), appearance: { shape: "dust", size: 1.1, sizeVariation: 0.5, opacity: 0.92, softness: 0.4 },
    motion: { amount: 0.25, floating: 0.35, noise: 0.5 }, background: DARK, environment: { ambientCount: 14_000, ambientOpacity: 0.4, ambientSpread: 1.35, vignette: 0.25 },
    emitter: emit({ style: "stream", direction: "angle", angle: Math.PI, spread: 0.45, reach: 1.7, life: 3.8, lifeVariation: 0.4, count: 90_000, source: "edge", facing: 0.75, drag: 1.4, turbulence: 0.4, size: 1, sizeStart: 0.9, sizeEnd: 0.35, opacity: 0.9, fadeOut: 0.6, delay: 0.5, ramp: 3.2 }),
  }),
  make("wind-sweep-right", "Wind Sweep", "Emission", "A steady wind peels streaks of dust off the right side.", ["#ffd9a8", "#24180e"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1.05, opacity: 0.95 }, motion: { amount: 0.2 }, background: DARK, environment: { ambientCount: 10_000, vignette: 0.3 },
    emitter: emit({ style: "stream", direction: "angle", angle: 0, spread: 0.22, reach: 2.4, life: 3, lifeVariation: 0.5, count: 110_000, source: "edge", facing: 0.8, drag: 0.4, wind: [0.25, 0.04, 0], turbulence: 0.55, streak: 0.3, sizeEnd: 0.3, ramp: 3 }),
  }),
  make("rising-embers", "Rising Embers", "Emission", "Glowing sparks climb from the bright parts and flicker out.", ["#ff9a3c", "#1a0c06"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1, opacity: 0.9 }, background: DARK, environment: { bloom: 0.55, bloomThreshold: 0.45, ambientCount: 8_000, vignette: 0.35 },
    emitter: emit({ style: "stream", direction: "angle", angle: UP, spread: 0.7, reach: 1.5, life: 3.2, lifeVariation: 0.5, count: 100_000, source: "bright", facing: 0.3, gravity: -0.35, turbulence: 0.65, turbulenceScale: 2.2, size: 0.85, sizeStart: 1, sizeEnd: 0.1, tint: "#ff7a2a", tintAmount: 0.85, twinkle: 0.6, blend: "additive", fadeOut: 0.5 }),
  }),
  make("soft-smoke", "Soft Smoke", "Emission", "Particles swell and thin out as they rise, like smoke off the picture.", ["#b9c2cf", "#161a22"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1, softness: 0.7 }, background: NIGHT, environment: { haze: 0.1, hazeColor: "#aab6c8", vignette: 0.35 },
    emitter: emit({ style: "stream", direction: "angle", angle: UP, spread: 0.5, reach: 1.7, life: 5.2, lifeVariation: 0.4, count: 70_000, source: "edge", facing: 0.5, drag: 1, turbulence: 1, turbulenceScale: 1.2, size: 1.7, sizeStart: 0.6, sizeEnd: 2.4, opacity: 0.35, fadeIn: 0.25, fadeOut: 0.7, tint: "#b9c2cf", tintAmount: 0.6, ramp: 4 }),
  }),
  make("pollen-bloom", "Pollen Bloom", "Emission", "A soft cloud of pollen puffs out in every direction and hangs around the picture.", ["#ffe27a", "#2c3b1f"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1.05 }, background: DARK, environment: { ambientCount: 6_000, vignette: 0.3 },
    emitter: emit({ style: "stream", direction: "radial", spread: 0.45, reach: 0.6, life: 3.6, lifeVariation: 0.5, count: 80_000, source: "all", drag: 1.8, turbulence: 0.55, turbulenceScale: 2.4, size: 0.9, sizeEnd: 0.2, twinkle: 0.3, opacity: 0.85, ramp: 3 }),
  }),
  make("edge-halo", "Edge Halo", "Emission", "A thin glowing halo leaves the outline of the subject and fans outwards.", ["#7fe9ff", "#06141c"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { bloom: 0.5, bloomThreshold: 0.5, vignette: 0.4 },
    emitter: emit({ style: "stream", direction: "edges", spread: 0.25, reach: 0.5, life: 2.6, lifeVariation: 0.3, count: 100_000, source: "edge", drag: 1, turbulence: 0.2, size: 0.85, sizeEnd: 0.15, tint: "#7fe9ff", tintAmount: 0.65, blend: "additive", opacity: 0.9, ramp: 2.5 }),
  }),
  make("falling-ash", "Falling Ash", "Emission", "Grey ash sifts down and sideways off the picture.", ["#cfcfcf", "#1a1a1a"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { vignette: 0.4 },
    emitter: emit({ style: "stream", direction: "angle", angle: DOWN, spread: 0.4, reach: 0.9, life: 4.4, lifeVariation: 0.5, count: 90_000, source: "dark", facing: 0.4, gravity: 0.55, wind: [-0.12, 0, 0], turbulence: 0.55, size: 0.9, sizeEnd: 0.4, tint: "#cfcfcf", tintAmount: 0.5, opacity: 0.8, ramp: 3.4 }),
  }),
  make("spiral-vortex", "Spiral Vortex", "Emission", "The stream leaves in a wide spiral around the picture.", ["#9a7bff", "#120d26"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: NIGHT, environment: { vignette: 0.35 },
    emitter: emit({ style: "stream", direction: "radial", spread: 0.2, reach: 1.9, life: 4.2, lifeVariation: 0.3, count: 120_000, source: "edge", drag: 0.8, swirl: 4.2, turbulence: 0.2, streak: 0.2, size: 0.95, sizeEnd: 0.25, ramp: 3 }),
  }),
  make("pulse-rings", "Pulse Rings", "Emission", "Rings of dust leave the picture in waves, from the centre outwards.", ["#9fe2ff", "#0b1822"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { vignette: 0.35 },
    emitter: emit({ style: "ripple", direction: "radial", spread: 0.1, period: 3.2, wave: 0.7, life: 1.8, lifeVariation: 0.1, reach: 0.65, count: 110_000, source: "all", drag: 0.6, turbulence: 0.1, tint: "#9fe2ff", tintAmount: 0.5, size: 1.1, sizeEnd: 0.3, delay: 0.6, ramp: 0.2 }),
  }),
  make("burst-loop", "Burst Loop", "Emission", "The picture releases a burst of dust, which fades away before the next one.", ["#ffb870", "#2a1608"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { vignette: 0.35 },
    emitter: emit({ style: "burst", direction: "radial", spread: 0.5, period: 4, life: 2.6, lifeVariation: 0.2, reach: 2.2, count: 110_000, source: "edge", drag: 3, turbulence: 0.15, streak: 0.3, size: 1.05, sizeEnd: 0.2, delay: 0.8, ramp: 0.2 }),
  }),
  make("absorb-gather", "Absorb & Gather", "Emission", "Dust streams in from the dark and is drawn into the picture.", ["#7fd6ff", "#0b1220"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { vignette: 0.35 },
    emitter: emit({ style: "stream", reverse: true, direction: "radial", spread: 0.5, reach: 1.9, life: 3.4, lifeVariation: 0.4, count: 110_000, source: "edge", drag: -1, turbulence: 0.3, size: 1, sizeStart: 0.3, sizeEnd: 0.9, fadeIn: 0.45, fadeOut: 0.3, tint: "#7fd6ff", tintAmount: 0.4, ramp: 3 }),
  }),
  make("sweep-scan", "Sweep Scan", "Emission", "A scan line crosses the picture and throws dust off as it passes.", ["#6ee7ff", "#06141c"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: DARK, environment: { bloom: 0.45, bloomThreshold: 0.5, vignette: 0.4 },
    emitter: emit({ style: "sweep", direction: "edges", angle: 0, spread: 0.45, period: 4.5, wave: 0.55, life: 2.4, lifeVariation: 0.2, reach: 0.7, count: 80_000, source: "all", drag: 1, turbulence: 0.2, tint: "#6ee7ff", tintAmount: 0.55, blend: "additive", opacity: 0.6, size: 0.85, sizeEnd: 0.2, delay: 0.6, ramp: 0.2 }),
  }),
  make("directional-peel", "Directional Peel", "Emission", "A directional front lifts dust from the facing edge and peels progressively into the picture.", ["#ffc78a", "#17233b"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: NIGHT, environment: { bloom: 0.35, bloomThreshold: 0.5, vignette: 0.35 },
    emitter: emit({ style: "peel", direction: "angle", angle: 0, spread: 0.38, period: 4.8, wave: 0.65, life: 3.1, lifeVariation: 0.25, reach: 1.35, count: 100_000, source: "edge", facing: 0.8, drag: 1.1, turbulence: 0.45, turbulenceScale: 1.8, size: 1, sizeEnd: 0.28, tint: "#ffc78a", tintAmount: 0.35, opacity: 0.88, delay: 0.5, ramp: 1.8 }),
  }),
  make("fountain", "Fountain", "Emission", "Dust shoots up from the picture and falls back under gravity.", ["#ffe29a", "#1d2a40"], {
    sampling: dense(220_000), appearance: { shape: "dust", size: 1 }, background: NIGHT, environment: { vignette: 0.35 },
    emitter: emit({ style: "stream", direction: "angle", angle: UP, spread: 0.35, reach: 1.9, life: 2.8, lifeVariation: 0.3, count: 90_000, source: "bright", facing: 0.4, drag: 0.2, gravity: 1.3, wind: [0.05, 0, 0], turbulence: 0.15, size: 0.95, sizeEnd: 0.3, ramp: 2.8 }),
  }),
  make("orbit-halo-3d", "Orbit Halo 3D", "Emission", "In 3D the dust leaves in every direction and forms a slowly turning halo around the relief.", ["#9fd8ff", "#080c18"], {
    mode: "3d", depth: { method: "brightness", strength: 1.1, thickness: 0.12 }, sampling: dense(200_000), appearance: { shape: "dust", size: 0.95 }, background: NIGHT,
    camera: { yaw: 0.35, pitch: 0.15, distance: 4.2, autoRotate: 0.22 }, environment: { bloom: 0.4, bloomThreshold: 0.5, vignette: 0.4 },
    emitter: emit({ style: "stream", direction: "radial", spread: 1.1, reach: 1.3, life: 4.2, lifeVariation: 0.4, count: 120_000, source: "edge", drag: 1.2, turbulence: 0.4, size: 0.9, sizeEnd: 0.25, tint: "#9fd8ff", tintAmount: 0.4, blend: "additive", opacity: 0.8, ramp: 3.4 }),
  }),

  /* ───────────── Image Reconstruction ───────────── */
  make("gather-dust", "Gather Dust Portrait", "Image Reconstruction", "Dense organic dust that dissolves to the left, original colours, drifting specks around it.", ["#8fb3ff", "#1c2a4a"], {
    sampling: dense(260_000), appearance: { shape: "dust", size: 1.1, sizeVariation: 0.5, opacity: 0.92, softness: 0.4 },
    motion: { amount: 0.35, floating: 0.4, noise: 0.6 }, background: DARK, environment: { dispersion: LEFT, ambientCount: 26_000, ambientOpacity: 0.45, ambientSpread: 1.35, vignette: 0.25 },
  }),
  make("black-dust-paper", "Black Dust on Paper", "Image Reconstruction", "Ink-black dust on warm paper, dispersing to the right.", ["#1b1b1b", "#f3f2ed"], {
    sampling: dense(280_000), appearance: { shape: "dust", size: 1.05, colorMode: "mono", mono: "#101010", opacity: 0.95, colorVariation: 0.2 },
    motion: { amount: 0.3 }, background: PAPER, environment: { dispersion: RIGHT, ambientCount: 20_000, ambientOpacity: 0.55, grain: 0.2 },
  }),
  make("white-dust-black", "White Dust on Black", "Image Reconstruction", "Luminous white dust on black with a soft bloom.", ["#ffffff", "#000000"], {
    sampling: dense(300_000), appearance: { shape: "dust", size: 1, colorMode: "mono", mono: "#ffffff", opacity: 0.9, glow: 0.4, glowRadius: 2.2 },
    background: { mode: "solid", color: "#000000" }, environment: { dispersion: { ...RIGHT, amount: 0.9 }, bloom: 0.5, bloomThreshold: 0.6, ambientCount: 22_000 },
  }),
  make("blue-ink-dust", "Blue Ink Dust", "Image Reconstruction", "Deep blue duotone dust on near-black.", ["#2a6fdb", "#0b1d3a"], {
    sampling: dense(240_000), appearance: { shape: "dust", colorMode: "brightness", palette: ["#050b1a", "#123a8f", "#3b8cff", "#bfe3ff"], opacity: 0.95, size: 1.1 },
    background: DARK, environment: { dispersion: LEFT, ambientCount: 18_000, haze: 0.18, hazeColor: "#2a4d9a" },
  }),
  make("fine-grain-photo", "Fine Grain Photo", "Image Reconstruction", "A photograph rebuilt from hundreds of thousands of tiny exact-colour points.", ["#d9c7a8", "#3b2f27"], {
    sampling: dense(420_000, { placement: { uniform: 0.2, random: 0, poisson: 0.8, organic: 0 }, randomness: 0.35, minSize: 0.7, maxSize: 1.1 }),
    appearance: { shape: "circle", size: 0.95, sizeVariation: 0.1, softness: 0.3, opacity: 1 }, motion: { amount: 0.05 }, background: DARK, environment: { ambientCount: 0 },
  }),
  make("pixel-mosaic", "Pixel Mosaic", "Image Reconstruction", "A square-tile mosaic with a limited colour palette.", ["#ff7a59", "#6a5cff"], {
    sampling: { count: 60_000, placement: { uniform: 1, random: 0, poisson: 0, organic: 0 }, randomness: 0.05, importance: { base: 1, adaptive: 0, edge: 0, brightness: 0, color: 0, detail: 0 } },
    appearance: { shape: "square", size: 1.15, sizeVariation: 0, colorMode: "quantize", quantizeLevels: 5, sharpness: 1, softness: 0.1 }, motion: { amount: 0.04 }, background: DARK, environment: { ambientCount: 0 },
  }),

  /* ───────────── Atmospheric ───────────── */
  make("floating-dust", "Floating Dust Field", "Atmospheric", "The picture sits quietly inside a large field of drifting dust.", ["#cfd8ff", "#10131c"], {
    appearance: { size: 1.1 }, motion: { amount: 0.4, floating: 0.5 }, background: DARK, environment: { ambientCount: 60_000, ambientOpacity: 0.5, ambientSpread: 1.8, ambientDrift: 0.9, ambientSize: 1.1 },
  }),
  make("soft-bokeh", "Soft Bokeh Haze", "Atmospheric", "Large out-of-focus specks behind a hazy picture.", ["#ffd9a0", "#2a2338"], {
    appearance: { glow: 0.6, glowRadius: 2.2, opacity: 0.85 }, background: NIGHT, environment: { backgroundCount: 260, backgroundOpacity: 0.55, haze: 0.3, hazeColor: "#ffb870", bloom: 0.35, bloomRadius: 1.6, ambientCount: 12_000, blur: 0.08 },
  }),
  make("starfield-drift", "Starfield Drift", "Atmospheric", "Streams of particles sweep past the picture.", ["#9db4ff", "#05060a"], {
    appearance: { glow: 0.3 }, background: DARK, environment: { streamCount: 14_000, streamSpeed: 1.3, streamAngle: 0.35, streamLength: 1.6, ambientCount: 30_000, ambientOpacity: 0.5, trails: 0.5 },
  }),
  make("fog-veil", "Fog Veil", "Atmospheric", "Depth fog swallows the far side of the picture.", ["#b9c6d8", "#1d2330"], {
    mode: "3d", depth: { method: "brightness", strength: 1.4, thickness: 0.3 }, background: { mode: "solid", color: "#1a2030" },
    environment: { fog: 0.85, fogColor: "#1a2030", haze: 0.3, hazeColor: "#8da2c4", ambientCount: 20_000 }, camera: { yaw: 0.55, pitch: 0.12, distance: 3.6 },
  }),
  make("light-rays", "Light Rays", "Atmospheric", "Bright shafts of scattered light through the dust.", ["#fff1c9", "#2b2b45"], {
    appearance: { glow: 0.4, opacity: 0.85 }, background: NIGHT, light: { azimuth: -0.8, elevation: 0.9, color: "#ffe9b0" }, environment: { scattering: 0.7, bloom: 0.4, haze: 0.25, hazeColor: "#ffd9a0", ambientCount: 30_000 },
  }),
  make("film-noir", "Film Grain Noir", "Atmospheric", "Black-and-white dust with grain and a heavy vignette.", ["#e8e8e8", "#101010"], {
    sampling: dense(200_000), appearance: { colorMode: "brightness", palette: ["#000000", "#6d6d6d", "#ffffff"], size: 1.1 }, background: { mode: "solid", color: "#0b0b0b" },
    environment: { grain: 0.6, vignette: 0.75, haze: 0.12, hazeColor: "#ffffff", dispersion: { ...LEFT, amount: 0.5 }, ambientCount: 14_000 },
  }),

  /* ───────────── Formation ───────────── */
  make("form-sphere", "Assemble From Sphere", "Formation", "Particles fly in from a surrounding sphere and settle into the picture.", ["#7fd6ff", "#1b2240"], {
    formation: { mode: "assemble", scatterShape: "sphere", strength: 2.2, stagger: 0.5, randomness: 0.8, easing: "outCubic" }, background: DARK, timeline: intro(),
  }),
  make("form-spiral", "Spiral Gather", "Formation", "A spiral pulls the dust into the picture.", ["#ffd0f0", "#2d1b46"], {
    formation: { mode: "spiral", strength: 1.6, turns: 1.6, stagger: 0.45, staggerBy: "radial", easing: "inOutCubic" }, background: DARK, timeline: intro(7),
  }),
  make("form-flow", "Flow Stream In", "Formation", "The picture flows in along a current from the left.", ["#9ee7ff", "#0e2230"], {
    formation: { mode: "flow", direction: [-1, 0.15, 0], strength: 2.4, turns: 1.4, stagger: 0.6, staggerBy: "x", randomness: 0.7 }, background: DARK, timeline: intro(),
  }),
  make("form-converge", "Converge To Point", "Formation", "Everything collapses to a single point, then blooms back out.", ["#ffffff", "#ff7a59"], {
    formation: { mode: "converge", strength: 1, stagger: 0.3, easing: "inOutCubic", start: [0, 0, 0] }, background: DARK, timeline: intro(5),
  }),
  make("form-sweep", "Directional Sweep", "Formation", "A wave of formation sweeps across the picture.", ["#fff1c9", "#3b2f27"], {
    formation: { mode: "directional", direction: [1, 0, 0], strength: 1.8, stagger: 0.8, staggerBy: "x", randomness: 0.4, easing: "outCubic" }, background: DARK, timeline: intro(5.5),
  }),
  make("form-dissolve", "Fade-In Dissolve", "Formation", "The picture materialises out of fading dust.", ["#dfe8ff", "#111827"], {
    formation: { mode: "dissolve", strength: 0.9, fade: 1, stagger: 0.7, staggerBy: "luma", randomness: 0.8, direction: [0.4, 1, 0] }, background: DARK, timeline: intro(5),
  }),

  /* ───────────── Disintegration ───────────── */
  make("wind-away", "Wind Blown Away", "Disintegration", "A gust carries the picture off to the right.", ["#d7e2ff", "#202a40"], {
    forces: [{ type: "wind", direction: [1, 0.2, 0], strength: 1.8, radius: 6, falloff: 0, scale: 1.4, animAmount: 0.4, animSpeed: 1.2 }],
    formation: { mode: "directional", direction: [1, 0.2, 0], strength: 3, stiffness: 14, damping: 5, stagger: 0.8, staggerBy: "x" }, background: DARK, timeline: intro(7),
  }),
  make("ash-fall", "Ash Fall", "Disintegration", "The picture crumbles and settles like ash.", ["#b4b4b4", "#2a2a2a"], {
    forces: [{ type: "gravity", direction: [0, -1, 0], strength: 1.2, radius: 6, falloff: 0 }, { type: "floor", position: [0, -1.05, 0], direction: [0, 1, 0], strength: 1 }],
    physics: { restitution: 0.25, friction: 1.6 },
    formation: { mode: "dissolve", direction: [0, -1, 0], strength: 1.2, stiffness: 6, damping: 3, stagger: 0.9, staggerBy: "y", fade: 0.2 }, appearance: { colorMode: "mono", mono: "#cfcfcf" }, background: DARK, timeline: intro(8),
  }),
  make("explode-reform", "Explode & Reform", "Disintegration", "A burst throws the particles out, then the spring pulls them home.", ["#ffb870", "#3a1d12"], {
    formation: { mode: "explode", strength: 2.6, stiffness: 22, damping: 6, stagger: 0.15, easing: "outBack" }, background: DARK, environment: { bloom: 0.4 }, timeline: intro(5),
  }),
  make("vortex-drain", "Vortex Drain", "Disintegration", "The picture is sucked into a whirlpool.", ["#9a7bff", "#120d26"], {
    forces: [{ type: "vortex", position: [0, 0, 0], radius: 2.4, strength: 2.2, falloff: 0.6, animAmount: 0.3 }, { type: "attraction", position: [0, 0, 0], radius: 2, strength: 0.6 }],
    formation: { mode: "converge", strength: 1.4, stiffness: 10, damping: 3.5 }, background: DARK, timeline: intro(6),
  }),
  make("scatter-burst", "Scatter Burst", "Disintegration", "Random scatter with long streaks.", ["#7fd6ff", "#0b1220"], {
    formation: { mode: "assemble", scatterShape: "box", strength: 3, randomness: 1, stagger: 0.6, easing: "outExpo", stiffness: 18 }, appearance: { motionBlur: 0.7 }, background: DARK, environment: { trails: 0.35 }, timeline: intro(5),
  }),
  make("edge-erosion", "Edge Erosion", "Disintegration", "The silhouette erodes into dust along its edges.", ["#f1d8b0", "#2d2a24"], {
    appearance: { size: 1.1 }, motion: { amount: 0.5, floating: 0.6 }, background: DARK,
    environment: { dispersion: { amount: 1, angle: 2.6, spread: 0.9, start: 0.15, edgeBias: 1, noise: 0.9, fade: 0.7, distance: 1.6 }, ambientCount: 30_000, ambientOpacity: 0.5 },
  }),

  /* ───────────── Deformation ───────────── */
  make("liquid-waves", "Liquid Waves", "Deformation", "The picture ripples like water.", ["#7fd6ff", "#143a5c"], {
    deformers: [{ type: "waveH", strength: 0.6, frequency: 3, amplitude: 0.06, speed: 1.1 }, { type: "waveV", strength: 0.4, frequency: 2, amplitude: 0.04, speed: 0.8 }], background: DARK,
  }),
  make("ripple-pool", "Ripple Pool", "Deformation", "Rings expand from the centre.", ["#a5f0ff", "#0f1f2e"], {
    deformers: [{ type: "ripple", strength: 0.9, frequency: 9, amplitude: 0.09, speed: 1.4, falloff: 0.8, offset: [0, 0, 0] }], background: DARK,
  }),
  make("twist-spin", "Twist Spin", "Deformation", "The picture winds up and unwinds.", ["#ffd0f0", "#2a1840"], {
    deformers: [{ type: "twist", strength: 0.8, radius: 1.8, falloff: 0.7, speed: 0.6 }], background: DARK,
  }),
  make("heat-haze", "Heat Haze", "Deformation", "A slow, wavering turbulence.", ["#ffb870", "#2a1608"], {
    deformers: [{ type: "turbulence", strength: 0.7, frequency: 2.2, amplitude: 0.1, speed: 0.6, iterations: 3 }], background: DARK, environment: { haze: 0.15, hazeColor: "#ffb870" },
  }),
  make("breathing-pinch", "Breathing Pinch", "Deformation", "The picture swells and contracts.", ["#bfe3ff", "#123a8f"], {
    deformers: [{ type: "pinch", strength: 0.6, radius: 2.2, falloff: 0.8, speed: 0.7 }, { type: "expand", strength: 0.25, radius: 3, falloff: 0.5, speed: 0.5 }], background: DARK,
  }),
  make("glitch-shear", "Glitch Shear", "Deformation", "Bands of horizontal displacement.", ["#ff5fd2", "#2fe7ff"], {
    deformers: [{ type: "directional", strength: 0.9, direction: [1, 0, 0], frequency: 14, amplitude: 0.12, speed: 2.4 }, { type: "noise", strength: 0.2, frequency: 24, amplitude: 0.05, speed: 3 }],
    appearance: { colorMode: "palette", palette: ["#ff5fd2", "#2fe7ff", "#ffffff", "#14142b"] }, background: DARK,
  }),

  /* ───────────── 3D ───────────── */
  make("relief-depth", "Relief Depth", "3D", "Brightness becomes height: a lit relief you can orbit.", ["#d9c7a8", "#3b2f27"], {
    mode: "3d", depth: { method: "brightness", strength: 1.2, thickness: 0.1 }, light: { enabled: true, azimuth: -0.7, elevation: 0.8, influence: 0.85, intensity: 1.1 },
    background: DARK, camera: { yaw: 0.5, pitch: 0.15 }, environment: { ambientCount: 14_000 },
  }),
  make("floating-layers", "Floating Layers", "3D", "Strong parallax with depth fog.", ["#9db4ff", "#10152a"], {
    mode: "3d", depth: { method: "brightness", strength: 2.2, thickness: 0.2, falloff: 0.3 }, background: NIGHT, camera: { yaw: 0.6, pitch: 0.1, distance: 3.8, autoRotate: 0.1 },
    environment: { fog: 0.5, fogColor: "#0b1020", ambientCount: 30_000, ambientSpread: 1.4 },
  }),
  make("orbit-hologram", "Orbit Hologram", "3D", "A glowing additive hologram that turns slowly.", ["#5ad7ff", "#06101a"], {
    mode: "3d", depth: { method: "brightness", strength: 1.1, thickness: 0.12 }, appearance: { blend: "additive", glow: 0.7, glowRadius: 2, size: 0.8, colorMode: "brightness", palette: ["#02121f", "#0a5f8a", "#2fa8e0", "#9fe4ff"], opacity: 0.35 },
    background: DARK, camera: { yaw: 0.3, pitch: 0.12, autoRotate: 0.3 }, environment: { bloom: 0.6, bloomThreshold: 0.5, vignette: 0.4, ambientCount: 12_000 },
  }),
  make("volume-cloud", "Volume Cloud", "3D", "The picture inflates into a thick cloud of particles.", ["#fff1c9", "#2b2b45"], {
    mode: "3d", depth: { method: "volume", strength: 1.4, thickness: 1.1 }, sampling: { count: 220_000 }, background: NIGHT, camera: { yaw: 0.7, pitch: 0.25, autoRotate: 0.18 },
    appearance: { size: 1.2, opacity: 0.8 }, environment: { ambientCount: 18_000, haze: 0.2, hazeColor: "#ffd9a0" },
  }),
  make("parallax-dust", "Parallax Dust", "3D", "Dust in front of and behind the picture gives real depth.", ["#cfd8ff", "#0d0f18"], {
    mode: "3d", depth: { method: "brightness", strength: 0.9 }, background: DARK, camera: { yaw: 0.4, pitch: 0.1, autoRotate: 0.15 },
    environment: { ambientCount: 50_000, ambientSpread: 2.2, ambientOpacity: 0.55, backgroundCount: 300, backgroundOpacity: 0.4, fog: 0.3, fogColor: "#080a10" },
  }),
  make("cinematic-light", "Cinematic Light", "3D", "Key light, rim light and bloom on a relief.", ["#ffe9b0", "#1a1426"], {
    mode: "3d", depth: { method: "brightness", strength: 1.5, thickness: 0.1 }, light: { enabled: true, azimuth: 0.9, elevation: 0.5, intensity: 1.4, rim: 0.9, specular: 0.8, influence: 1, color: "#ffe9b0" },
    background: NIGHT, camera: { yaw: -0.5, pitch: 0.12 }, environment: { bloom: 0.35, scattering: 0.3, vignette: 0.5, ambientCount: 16_000 },
  }),

  /* ───────────── Interaction ───────────── */
  make("magnetic-dust", "Magnetic Dust", "Interaction", "Dust is pulled to your cursor and springs back.", ["#ff7a59", "#1a1010"], {
    interaction: { mode: "attract", radius: 0.5, strength: 1.4, falloff: 1.4, recovery: 1.2 }, formation: { stiffness: 30, damping: 7 }, background: DARK, environment: { ambientCount: 16_000 },
  }),
  make("swirl-cursor", "Swirl Cursor", "Interaction", "Touch and the dust swirls around your finger.", ["#9a7bff", "#0f0b20"], {
    interaction: { mode: "swirl", radius: 0.55, strength: 1.6, falloff: 1.2 }, formation: { stiffness: 26, damping: 6 }, background: DARK, environment: { ambientCount: 12_000 },
  }),
  make("ripple-touch", "Ripple Touch", "Interaction", "Press for a shockwave; hover for ripples.", ["#a5f0ff", "#0b1822"], {
    interaction: { mode: "ripple", radius: 0.7, strength: 1.5, falloff: 1, burst: true }, formation: { stiffness: 34, damping: 8 }, background: DARK,
  }),

  /* ───────────── Dispersion: the picture itself breaks into dust towards one side, in an endless loop ───────────── */
  make("living-dispersion", "Living Dispersion", "Dispersion", "Dust keeps lifting off the upper-left side on a clean white page. The still dispersion look, in motion.", ["#3f7d3a", "#ffffff"], {
    sampling: dense(320_000), appearance: { shape: "circle", size: 1.35, sizeVariation: 0.45, opacity: 1 }, motion: { amount: 0.15 }, background: WHITE,
    environment: { ambientCount: 6_000, ambientOpacity: 0.35, dispersion: { ...LIVING, angle: 2.5, start: 0.4, style: "flow", cycle: 4.5, delay: 0.6, ramp: 3 } },
  }),
  make("gust-peel", "Gust Peel", "Dispersion", "A gust front crosses the picture, blows the dust off to the left, then the picture settles back.", ["#8fb3ff", "#101a30"], {
    sampling: dense(260_000), appearance: { shape: "dust", size: 1.05, opacity: 0.95 }, background: DARK,
    environment: { ambientCount: 9_000, vignette: 0.3, dispersion: { ...LIVING, angle: Math.PI, start: 0.1, distance: 1.5, style: "gust", cycle: 5, wave: 0.65, delay: 0.6, ramp: 1.5 } },
  }),
  make("breathing-dust", "Breathing Dust", "Dispersion", "The right side dissolves into dust and re-forms, like slow breathing.", ["#ffd9a8", "#1b2438"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1.1, opacity: 0.95 }, background: NIGHT,
    environment: { bloom: 0.35, bloomThreshold: 0.55, vignette: 0.3, dispersion: { ...LIVING, amount: 0.9, angle: 0, start: 0.3, style: "breathe", cycle: 6, wave: 0.5, delay: 0.4, ramp: 2 } },
  }),
  make("gathering-winds", "Gathering Winds", "Dispersion", "Dust flies in from the left and builds the picture, again and again.", ["#7fd6ff", "#0b1220"], {
    sampling: dense(250_000), appearance: { shape: "dust", size: 1.05 }, background: DARK,
    environment: { vignette: 0.35, dispersion: { ...LIVING, angle: Math.PI, start: 0.2, distance: 1.7, style: "flow", gather: true, cycle: 4, delay: 0.3, ramp: 2.5 } },
  }),
  make("ink-unravel", "Ink Unravel", "Dispersion", "Black ink dust unravels from the picture towards the upper right on warm paper.", ["#1b1b1b", "#f3f2ed"], {
    sampling: dense(280_000), appearance: { shape: "dust", size: 1.05, colorMode: "mono", mono: "#101010", opacity: 0.95, colorVariation: 0.2 }, background: PAPER,
    environment: { grain: 0.2, ambientCount: 8_000, ambientOpacity: 0.4, dispersion: { ...LIVING, angle: Math.PI / 4, start: 0.4, style: "flow", cycle: 5.5, delay: 0.5, ramp: 3 } },
  }),
  make("rising-unravel", "Rising Unravel", "Dispersion", "The top of the picture turns to glowing dust that rises and fades.", ["#ff9a3c", "#1a0c06"], {
    sampling: dense(240_000), appearance: { shape: "dust", size: 1, opacity: 0.95, glow: 0.3 }, background: DARK,
    environment: { bloom: 0.5, bloomThreshold: 0.45, vignette: 0.35, dispersion: { ...LIVING, angle: Math.PI / 2, start: 0.35, fade: 0.75, distance: 1.3, style: "flow", cycle: 3.5, delay: 0.5, ramp: 2.5 } },
  }),

  /* ───────────── Morph ───────────── */
  make("morph-arc", "Arc Morph", "Morph", "For layers with two or more images: particles fly along arcs between them.", ["#7fd6ff", "#ff7a59"], {
    morph: { mapping: "spatial", path: "arc", artistic: 0.7, colorFollow: 1 }, formation: { stiffness: 30 }, background: DARK,
    timeline: { duration: 6, loop: "pingpong", tracks: [{ target: "morph.position", keys: [[0, 0], [3, 1, "inOutCubic"], [6, 1]] }] },
  }),
  make("morph-swirl", "Swirl Morph", "Morph", "The first image winds into the second.", ["#ffd0f0", "#9a7bff"], {
    morph: { mapping: "color", path: "swirl", artistic: 0.8, colorFollow: 0.6 }, formation: { stiffness: 26 }, background: DARK, appearance: { glow: 0.3 },
    timeline: { duration: 6, loop: "pingpong", tracks: [{ target: "morph.position", keys: [[0, 0], [3.2, 1, "inOutSine"], [6, 1]] }] },
  }),
];

export const PRESET_CATEGORIES: PresetCategory[] = ["Emission", "Dispersion", "Image Reconstruction", "Atmospheric", "Formation", "Disintegration", "Deformation", "3D", "Interaction", "Morph", "Custom"];

export const findPreset = (id: string, extra: Preset[] = []): Preset | undefined => [...BUILTIN_PRESETS, ...extra].find((p) => p.id === id);
