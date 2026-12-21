/**
 * The built-in preset library: 41 complete looks in seven categories. Every preset is plain data (see presetTypes) that goes
 * through the same applyPreset path as user presets, so each one is tested by loading it into a project and rendering it.
 */
import type { Preset, PresetCategory, PresetPatch } from "./presetTypes";

const DARK = { mode: "solid", color: "#06080d", color2: "#151b2b" } as const;
const NIGHT = { mode: "gradient", color: "#05060a", color2: "#1b2438" } as const;
const PAPER = { mode: "solid", color: "#f3f2ed", color2: "#d9d7ce" } as const;
const LEFT = { amount: 0.85, angle: Math.PI, spread: 0.6, start: 0.5, edgeBias: 0.7, noise: 0.6, fade: 0.6, distance: 1.1 };
const RIGHT = { ...LEFT, angle: 0 };
const dense = (count: number, extra: PresetPatch["sampling"] = {}): PresetPatch["sampling"] => ({
  count, placement: { uniform: 0, random: 0, poisson: 0.4, organic: 0.6 }, importance: { base: 0.25, adaptive: 0.6, edge: 0.6, brightness: 0, color: 0.1, detail: 0.6 }, randomness: 0.7, minSize: 0.5, maxSize: 1.4, ...extra,
});
const intro = (duration = 6): PresetPatch["timeline"] => ({ duration, loop: "loop", tracks: [{ target: "formation.progress", keys: [[0, 0], [duration * 0.42, 1, "outCubic"], [duration * 0.7, 1], [duration, 0, "inOutCubic"]] }] });

const make = (id: string, name: string, category: PresetCategory, description: string, swatch: [string, string], patch: PresetPatch): Preset => ({ id, name, category, description, swatch, patch });

export const BUILTIN_PRESETS: Preset[] = [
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

export const PRESET_CATEGORIES: PresetCategory[] = ["Image Reconstruction", "Atmospheric", "Formation", "Disintegration", "Deformation", "3D", "Interaction", "Morph", "Custom"];

export const findPreset = (id: string, extra: Preset[] = []): Preset | undefined => [...BUILTIN_PRESETS, ...extra].find((p) => p.id === id);
