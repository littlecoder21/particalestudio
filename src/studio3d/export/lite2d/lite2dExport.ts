/**
 * Lightweight website export: the studio's Canvas 2D engine as a dependency-free component.
 *
 *   index.html · style.css · particle-canvas.js (engine, ~18 KB) · particle-scene.js (settings + particle data)
 *   plus a single self-contained HTML file and a ZIP.
 *
 * No Three.js, no WebGL, no network request. The particle data is the CURRENT frame of the studio, quantised
 * (14 bytes per particle, 16-bit positions) and base64 encoded; a count limit takes a fair subsample because
 * formations are shuffled.
 */
import type { CameraSettings, Project3D } from "../../types";
import { AP_SLOTS, packAppearance } from "../../appearance/uniforms";
import { appearanceFrameParams, computeAppearanceArrays, makeAppearanceArrays, profileSprite } from "../../render/appearanceCpu";
import { normalizeRenderSettings } from "../../render/settings";
import { LITE2D_ENGINE_SRC } from "./sources.generated";
import { zipStore } from "./zipStore";

export interface Lite2DSource { n: number; pos: Float32Array; nrm: Float32Array; t: Float32Array; size: Float32Array; alpha: Float32Array; phase: Float32Array; layer: Uint8Array; radius: number }
export type ZoomMode = "off" | "modifier" | "always";
export type TouchMode = "scroll" | "capture";
export interface Lite2DOptions {
  /** 0 = every captured particle. */
  maxParticles: number; animation: boolean; autoRotate: boolean; interaction: boolean; zoom: ZoomMode; touch: TouchMode;
  transparent: boolean; dprCap: number; pulse: boolean; breathe: number; glow: boolean;
}
export const DEFAULT_LITE2D: Lite2DOptions = { maxParticles: 0, animation: true, autoRotate: true, interaction: true, zoom: "modifier", touch: "scroll", transparent: false, dprCap: 2, pulse: true, breathe: 0.012, glow: true };

export interface Lite2DFile { path: string; content: string }
export interface Lite2DPackage {
  files: Lite2DFile[]; singleHtml: string; particles: number;
  sizes: { engine: number; data: number; total: number; singleHtml: number; perParticle: number; files: { path: string; bytes: number }[] };
  notes: string[];
}

const utf8 = (s: string) => new TextEncoder().encode(s).length;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
function b64(bytes: Uint8Array): string { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
const q8 = (v: number, max: number) => Math.max(0, Math.min(255, Math.round((v / max) * 255)));

/** Packs the particles into the planar binary block the runtime's decode() reads. Exported for tests. */
export function packLite2D(project: Project3D, src: Lite2DSource, maxParticles: number) {
  const n = maxParticles > 0 ? Math.min(src.n, maxParticles) : src.n;
  let extent = 1e-6, sizeMax = 1e-6, alphaMax = 1e-6;
  for (let i = 0; i < n * 3; i++) extent = Math.max(extent, Math.abs(src.pos[i]));
  for (let i = 0; i < n; i++) { sizeMax = Math.max(sizeMax, src.size[i]); alphaMax = Math.max(alphaMax, src.alpha[i]); }
  extent *= 1.0001;
  const ap = packAppearance(project.look.appearance, new Float32Array(AP_SLOTS * 4)), apP = appearanceFrameParams(ap);
  const apArr = makeAppearanceArrays(apP.on ? n : 0);
  let apSizeMax = 1e-6, apAlphaMax = 1e-6;
  if (apP.on) { computeAppearanceArrays(src.phase, n, ap, apArr); for (let i = 0; i < n; i++) { apSizeMax = Math.max(apSizeMax, apArr.size[i]); apAlphaMax = Math.max(apAlphaMax, apArr.alpha[i]); } }
  const bytes = new Uint8Array(n * 6 + n * 3 + n * 5 + (apP.on ? n * 3 : 0)), pv = new DataView(bytes.buffer);
  let o = 0;
  for (let i = 0; i < n * 3; i++, o += 2) pv.setInt16(o, Math.round((src.pos[i] / extent) * 32767), true);
  for (let i = 0; i < n * 3; i++, o++) bytes[o] = Math.round(Math.max(-1, Math.min(1, src.nrm[i])) * 127) & 255;
  for (let i = 0; i < n; i++) bytes[o++] = q8(src.t[i], 1);
  for (let i = 0; i < n; i++) bytes[o++] = q8(src.size[i], sizeMax);
  for (let i = 0; i < n; i++) bytes[o++] = q8(src.alpha[i], alphaMax);
  for (let i = 0; i < n; i++) bytes[o++] = q8(src.phase[i], 1);
  for (let i = 0; i < n; i++) bytes[o++] = src.layer[i] & 3;
  if (apP.on) {
    for (let i = 0; i < n; i++) bytes[o++] = q8(apArr.size[i], apSizeMax);
    for (let i = 0; i < n; i++) bytes[o++] = q8(apArr.alpha[i], apAlphaMax);
    for (let i = 0; i < n; i++) bytes[o++] = apArr.halo[i];
  }
  return { bytes, n, extent, sizeMax, alphaMax, ap: apP, apSizeMax, apAlphaMax };
}

export function buildLite2D(project: Project3D, src: Lite2DSource, camera: CameraSettings, opt: Lite2DOptions): Lite2DPackage {
  const p = packLite2D(project, src, opt.maxParticles), look = project.look, rs = normalizeRenderSettings(project.render), inter = project.interaction;
  const layers = [0, 1, 2, 3].map((i) => project.layers[i] ?? project.layers[project.layers.length - 1]);
  const config = {
    v: 1, name: project.name, count: p.n, extent: p.extent, sizeMax: p.sizeMax, alphaMax: p.alphaMax, radius: src.radius, focus: camera.distance, range: Math.max(0.5, src.radius),
    camera: { yaw: camera.yaw, pitch: camera.pitch, distance: camera.distance, fov: camera.fov, ortho: camera.projection === "orthographic", near: camera.near, target: camera.target, autoRotate: opt.autoRotate ? camera.autoRotate : 0 },
    look: {
      size: look.size, sizeVar: look.sizeVariation, sizeAtt: look.sizeAttenuation, opacity: look.opacity, emission: look.emission, exposure: look.exposure, shape: look.shape, softness: look.softness,
      blend: look.blend, glow: look.glow, glowRadius: look.glowRadius, edge: look.edgeBrightness, depthFade: look.depthFade, depthColor: look.depthColor, lighting: look.lighting,
      lightAz: look.lightAzimuth, lightEl: look.lightElevation, vignette: look.vignette, trails: look.trails, background: look.background, transparent: look.transparent, autoNormalize: look.autoNormalize,
    },
    layers: layers.map((l) => ({ sizeMul: l?.sizeMul ?? 1, opacityMul: l?.opacityMul ?? 1 })),
    palettes: layers.map((l) => (l?.palette ?? look.palette).map((s) => ({ t: s.t, color: s.color }))),
    ap: p.ap.on ? { on: true, sizeMax: p.apSizeMax, alphaMax: p.apAlphaMax, sizeVar: p.ap.sizeVar, haloSize: p.ap.haloSize, haloAmount: p.ap.haloAmount, depthCue: p.ap.depthCue, flicker: p.ap.flicker, pulse: p.ap.pulse, glint: p.ap.glint, seed: p.ap.seed, micro: p.ap.micro, profile: profileSprite(p.ap.profile) } : { on: false },
    options: {
      animation: opt.animation, autoRotate: opt.autoRotate, interaction: opt.interaction, zoom: opt.zoom, touch: opt.touch, pulse: opt.pulse, breathe: opt.animation ? opt.breathe : 0,
      dprCap: opt.dprCap, transparent: opt.transparent, glow: opt.glow, orbit: inter.dragMode === "orbit", respectReducedMotion: true, adaptive: true,
      roll: rs.canvas.roll, rollSpeed: rs.canvas.rollSpeed, repel: { tool: inter.tool, radius: inter.radius, strength: inter.strength },
    },
  };
  const bg = opt.transparent || look.transparent ? "transparent" : look.background;
  const sceneJs = `window.PARTICLE_CANVAS_SCENE=${JSON.stringify({ config, data: b64(p.bytes) })};\n`;
  const css = `/* ${esc(project.name)} — Canvas 2D particle scene */\nhtml,body{margin:0;background:${bg}}\n.pc-hero{position:relative;width:100%;height:100vh;height:100svh;min-height:320px;background:${bg};overflow:hidden}\n.pc-scene{position:absolute;inset:0}\n.pc-scene .pc-canvas{display:block;width:100%;height:100%}\n@media (prefers-reduced-motion:reduce){.pc-scene .pc-canvas{cursor:default}}\n`;
  const body = `<main class="pc-hero"><div class="pc-scene" data-particle-canvas></div></main>`;
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(project.name)}</title>`;
  const html = `<!doctype html>\n<html lang="en"><head>${head}<link rel="stylesheet" href="style.css"></head>\n<body>${body}\n<script src="particle-scene.js"></script>\n<script src="particle-canvas.js"></script>\n</body></html>\n`;
  const safe = (s: string) => s.replace(/<\/script/gi, "<\\/script");
  const single = `<!doctype html>\n<html lang="en"><head>${head}<style>${css}</style></head>\n<body>${body}\n<script>${safe(sceneJs)}</script>\n<script>${safe(LITE2D_ENGINE_SRC)}</script>\n</body></html>\n`;
  const readme = `# ${project.name} — Canvas 2D particle scene\n\nNo dependencies, no WebGL, no network requests.\n\n- \`index.html\` demo page\n- \`style.css\` container styling\n- \`particle-canvas.js\` the engine (${(utf8(LITE2D_ENGINE_SRC) / 1024).toFixed(1)} KB)\n- \`particle-scene.js\` settings and ${p.n.toLocaleString()} particles\n\nEmbed in any page:\n\n\`\`\`html\n<div data-particle-canvas style="height:480px"></div>\n<script src="particle-scene.js"></script>\n<script src="particle-canvas.js"></script>\n\`\`\`\n\nControl it from JavaScript:\n\n\`\`\`js\nconst scene = ParticleCanvas.create(element, PARTICLE_CANVAS_SCENE, { autoRotate: false, zoom: "always" });\nscene.pause(); scene.play(); scene.destroy();\n\`\`\`\n\nUser input: drag to orbit, ctrl/⌘ + wheel or pinch to zoom, click for a pulse, arrow keys when focused.\nThe scene respects prefers-reduced-motion and pauses when hidden or off-screen.\n`;
  const files: Lite2DFile[] = [{ path: "index.html", content: html }, { path: "style.css", content: css }, { path: "particle-canvas.js", content: LITE2D_ENGINE_SRC }, { path: "particle-scene.js", content: sceneJs }, { path: "README.md", content: readme }];
  const sizes = files.map((f) => ({ path: f.path, bytes: utf8(f.content) }));
  const notes: string[] = [];
  if (project.behaviors.some((b) => b.enabled) || project.deformers.some((d) => d.enabled)) notes.push("Behaviours and deformers are not simulated in the export: it shows the captured frame with breathing, pointer forces and tap pulses.");
  const ap = packAppearance(project.look.appearance, new Float32Array(AP_SLOTS * 4));
  if (ap[0] > 0.5 && (ap[13 * 4 + 1] > 0.5 || ap[16 * 4] > 0.5 || ap[11 * 4 + 1] > 0.5)) notes.push("Appearance forms, structure and colour response are WebGL-only and are not included.");
  if (look.grain > 0.01) notes.push("Film grain is WebGL-only and is not included.");
  if (project.count > 30000 && p.n > 30000) notes.push("Canvas 2D is CPU-bound: consider limiting the exported particle count.");
  return { files, singleHtml: single, particles: p.n, sizes: { engine: utf8(LITE2D_ENGINE_SRC), data: utf8(sceneJs), total: sizes.reduce((s, f) => s + f.bytes, 0), singleHtml: utf8(single), perParticle: p.bytes.length / Math.max(1, p.n), files: sizes }, notes };
}

export const buildLite2DZip = (pkg: Lite2DPackage, folder = "canvas-scene") => zipStore(pkg.files.map((f) => ({ path: `${folder}/${f.path}`, content: f.content })));
