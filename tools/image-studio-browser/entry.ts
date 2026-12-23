/**
 * Browser-side half of the Image Particle Studio GPU tests. Bundled by run.mjs and executed in headless Chromium (WebGL2).
 * Everything is exposed on window.T and returns plain JSON so the Node side can assert on it.
 */
import { OrbitCamera } from "../../src/studio3d/camera";
import { defaultEmitter, defaultProject, makeLayer } from "../../src/imageParticleStudio/core/defaults";
import { normalizeProject } from "../../src/imageParticleStudio/core/project";
import { DEFORMER_TYPES, FORCE_TYPES, FORMATION_MODES, INTERACTION_MODES, SHAPES, COLOR_MODES } from "../../src/imageParticleStudio/core/types";
import type { Emitter, ImageProject, Layer } from "../../src/imageParticleStudio/core/types";
import { encodePaint, paintDab } from "../../src/imageParticleStudio/core/area";
import { AREA_GRID } from "../../src/imageParticleStudio/core/types";
import { buildEmitterPool } from "../../src/imageParticleStudio/image/EmitterSources";
import { emitterSettleTime, emitterSourceKey } from "../../src/imageParticleStudio/core/emitter";
import { emitterControls } from "../../src/imageParticleStudio/ui/emitterControls";
import { sampleImage } from "../../src/imageParticleStudio/image/ImageSampler";
import type { RGBAImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import { depthToZ } from "../../src/imageParticleStudio/image/DepthEstimator";
import type { ParticleBuffer } from "../../src/imageParticleStudio/core/ParticleBuffer";
import { ImageRenderer } from "../../src/imageParticleStudio/rendering/ImageRenderer";
import { createPointerSnapshot } from "../../src/imageParticleStudio/rendering/uniformPacking";
import { formationTarget, localProgress } from "../../src/imageParticleStudio/animation/FormationEngine";
import { alignTo, mapParticles } from "../../src/imageParticleStudio/image/ImageMapper";
import { BUILTIN_PRESETS } from "../../src/imageParticleStudio/presets/builtin";
import { applyPreset } from "../../src/imageParticleStudio/presets/applyPreset";
import { StudioRuntime } from "../../src/imageParticleStudio/runtime/StudioRuntime";
import { loadImageAsset, rasterizeShape, rasterizeText } from "../../src/imageParticleStudio/image/ImageLoader";
import { parseProject } from "../../src/imageParticleStudio/core/project";
import { MainThreadSampler } from "../../src/imageParticleStudio/workers/SamplerBackend";
import { pickVideoType, recordVideo, renderSequence, renderStill } from "../../src/imageParticleStudio/export/capture";
import { deformerControls } from "../../src/imageParticleStudio/ui/deformerControls";
import { prepareExportProject } from "../../src/imageParticleStudio/export/payload";

/** 240×180 picture: warm disc and cool block on a transparent ground, with a luminance ramp so depth varies. */
function picture(shift = 0): RGBAImage {
  const w = 240, h = 180;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    const d = Math.hypot(x - (80 + shift), y - 90);
    const disc = d < 52;
    const block = x > 150 && x < 215 && y > 45 && y < 135;
    if (disc) { const k = 1 - d / 60; data[o] = 255 * (0.55 + 0.45 * k); data[o + 1] = 120 * k + 30; data[o + 2] = 60; data[o + 3] = 255; }
    else if (block) { const k = (y - 45) / 90; data[o] = 40; data[o + 1] = 110 + 100 * k; data[o + 2] = 230; data[o + 3] = 255; }
    else { data[o] = data[o + 1] = data[o + 2] = 20; data[o + 3] = 0; }
  }
  return { width: w, height: h, data };
}

interface Rig {
  canvas: HTMLCanvasElement;
  renderer: ImageRenderer;
  project: ImageProject;
  layer: Layer;
  camera: OrbitCamera;
  buffer: ParticleBuffer;
  pointers: ReturnType<typeof createPointerSnapshot>;
  time: number;
}

async function rig(opts: { count?: number; mode?: "2d" | "3d"; width?: number; height?: number; depth?: boolean; shift?: number } = {}): Promise<Rig> {
  const canvas = document.createElement("canvas");
  canvas.style.width = `${opts.width ?? 320}px`; canvas.style.height = `${opts.height ?? 240}px`;
  document.body.appendChild(canvas);
  const renderer = new ImageRenderer(canvas, { preserveDrawingBuffer: true });
  renderer.resize(opts.width ?? 320, opts.height ?? 240, 1);
  const project = defaultProject(opts.mode ?? "2d");
  const layer = makeLayer("Test", []);
  layer.sampling.count = opts.count ?? 6000;
  layer.sampling.resolution = 240;
  layer.sampling.background = { mode: "alpha", threshold: 0.1, feather: 0 };
  layer.depth.method = opts.depth === false ? "flat" : "brightness";
  layer.depth.strength = 0.8;
  layer.motion.amount = 0;
  layer.formation.progress = 1;
  project.layers = [layer];
  project.activeLayer = layer.id;
  project.environment.ambientCount = 0;
  project.interaction.enabled = false;
  project.render.postFx = false;
  project.background = { mode: "solid", color: "#101218", color2: "#1c2030" };
  const sampled = await sampleImage({ image: picture(opts.shift ?? 0), sampling: layer.sampling, depth: layer.depth });
  renderer.setLayer({ id: layer.id, a: sampled.buffer, slotBase: 0 });
  const camera = new OrbitCamera();
  camera.apply(project.camera);
  return { canvas, renderer, project, layer, camera, buffer: sampled.buffer, pointers: createPointerSnapshot(), time: 0 };
}

function frame(r: Rig, dt = 1 / 60, advance = true) {
  if (advance) r.time += dt;
  return { project: r.project, time: r.time, dt, camera: r.camera, pointers: r.pointers, fraction: 1 };
}

function settle(r: Rig, frames: number, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) r.renderer.render(frame(r, dt));
}

function snapshot(r: Rig) {
  const out = r.renderer.capture(frame(r, 0, false));
  return out;
}

function stats(img: { width: number; height: number; data: Uint8ClampedArray }, bg: [number, number, number] = [16, 18, 24]) {
  let lit = 0, sum = 0, nan = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const d = Math.abs(img.data[i] - bg[0]) + Math.abs(img.data[i + 1] - bg[1]) + Math.abs(img.data[i + 2] - bg[2]);
    if (d > 30) lit++;
    sum += img.data[i] + img.data[i + 1] + img.data[i + 2];
    if (Number.isNaN(img.data[i])) nan++;
  }
  return { lit: lit / (img.width * img.height), mean: sum / (img.data.length / 4 * 3), nan };
}

function diff(a: { data: Uint8ClampedArray }, b: { data: Uint8ClampedArray }): number {
  let s = 0;
  for (let i = 0; i < a.data.length; i += 4) s += Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]);
  return s / (a.data.length / 4 * 3);
}

function toDataUrl(img: { width: number; height: number; data: Uint8ClampedArray }): string {
  const c = document.createElement("canvas");
  c.width = img.width; c.height = img.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  return c.toDataURL("image/png");
}

/** FNV-1a hash of every byte plus a 4x down-sampled copy (for a tolerant comparison). */
function frameSummary(img: { width: number; height: number; data: Uint8ClampedArray }) {
  let h = 2166136261;
  for (let i = 0; i < img.data.length; i++) { h ^= img.data[i]; h = Math.imul(h, 16777619) >>> 0; }
  const w4 = Math.floor(img.width / 4), h4 = Math.floor(img.height / 4);
  const small: number[] = [];
  for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const o = ((y * 4) * img.width + x * 4) * 4; small.push(img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]); }
  let lit = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 90) lit++;
  return { hash: h, width: img.width, height: img.height, small, lit: lit / (img.data.length / 4) };
}

function cleanup(r: Rig) { r.renderer.dispose(); r.canvas.remove(); }

/* ───────────────────────────── emitter helpers ───────────────────────────── */

/** Switches the layer's emitter on with `patch`, builds its launch-point pool and uploads it (what the runtime does on every source change). */
function giveEmitter(r: Rig, patch: Partial<Emitter> = {}): Emitter {
  r.layer.emitter = { ...defaultEmitter(), enabled: true, size: 1.8, count: 30000, ...patch };
  const e = r.layer.emitter;
  r.renderer.setEmitterPool(r.layer.id, buildEmitterPool(r.buffer, e, r.layer.sampling.seed), emitterSourceKey(e));
  return e;
}

function renderAt(r: Rig, t: number, emitterOn = true, fraction = 1) {
  r.layer.emitter.enabled = emitterOn;
  r.time = t;
  return r.renderer.capture({ ...frame(r, 0, false), fraction });
}

/** Where pixels differ between two frames: weighted centre and bounding box of the changed area. */
function diffMass(a: { width: number; height: number; data: Uint8ClampedArray }, b: { data: Uint8ClampedArray }, thr = 24) {
  let sx = 0, sy = 0, sw = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1, n = 0;
  for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
    const o = (y * a.width + x) * 4;
    const d = Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2]);
    if (d <= thr) continue;
    sx += x * d; sy += y * d; sw += d; n++;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { cx: sw ? sx / sw : 0, cy: sw ? sy / sw : 0, minX, maxX, minY, maxY, n };
}

function litBox(img: { width: number; height: number; data: Uint8ClampedArray }, bg: [number, number, number] = [16, 18, 24]) {
  let sx = 0, sy = 0, n = 0, minX = 1e9, maxX = -1, minY = 1e9, maxY = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    const o = (y * img.width + x) * 4;
    if (Math.abs(img.data[o] - bg[0]) + Math.abs(img.data[o + 1] - bg[1]) + Math.abs(img.data[o + 2] - bg[2]) <= 30) continue;
    sx += x; sy += y; n++;
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { cx: n ? sx / n : 0, cy: n ? sy / n : 0, minX, maxX, minY, maxY, n };
}

/** Screen pixels per world unit at the image plane (2D camera). */
function pixelsPerUnit(r: Rig): number {
  r.camera.updateMatrices(r.canvas.width / r.canvas.height);
  const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0];
  r.camera.project(0, 0, 0, a); r.camera.project(1, 0, 0, b);
  return (b[0] - a[0]) * 0.5 * r.canvas.width;
}


const T = {
  /** Animated directional dispersion and area masks. */
  async disperse() {
    const r = await rig({ count: 9000, width: 240, height: 200 });
    settle(r, 2);
    const env = r.project.environment;
    const base = { ...env.dispersion, amount: 0.9, angle: Math.PI, spread: 0.5, start: 0.45, edgeBias: 0.3, noise: 0.4, fade: 0.5, distance: 0.9, cycle: 3, wave: 0.6, delay: 0.5, ramp: 2, gather: false, style: "flow" as const, animate: true };
    const at = (t: number, patch: Partial<typeof env.dispersion> = {}) => {
      env.dispersion = { ...base, ...patch };
      r.time = t;
      return r.renderer.capture(frame(r, 0, false));
    };
    const clean = at(0, { amount: 0, animate: false });
    const change = (img: ReturnType<typeof at>) => diffMass(clean, img, 30).n;
    const out: Record<string, unknown> = {};
    out.atStart = change(at(0.3));
    out.growth = [1.2, 2.2, 3.5, 9].map((t) => change(at(t)));
    out.moving = diffMass(at(9), at(9.35), 30).n;
    out.pure = diffMass(at(9), at(9), 0).n;
    // The stream goes where the angle points.
    const left = diffMass(clean, at(9), 30), right = diffMass(clean, at(9, { angle: 0 }), 30);
    out.leftDx = left.cx; out.rightDx = right.cx;
    out.gather = diffMass(at(9), at(9, { gather: true }), 30).n;
    for (const style of ["gust", "breathe"] as const) {
      const frames = [6, 7, 8, 9].map((t) => at(t, { style }));
      out[style] = Math.min(...frames.slice(1).map((f, i) => diffMass(frames[i], f, 30).n));
      out[`${style}Max`] = Math.max(...frames.map(change));
    }
    // Breathe returns to the clean picture at the end of each breath (no front delay, no lead).
    out.exhale = change(at(0.5 + 3 * 3, { style: "breathe", wave: 0 }));
    // Areas: only the chosen part moves. Check against the half of the screen that must stay untouched.
    const area = { ...base.area, shape: "side" as const, angle: Math.PI, coverage: 0.35, softness: 0.1 };
    const sided = at(9, { area, angle: Math.PI, spread: 0, noise: 0 });
    const d = diffMass(clean, sided, 30);
    const box = litBox(clean);
    out.areaMaxX = (d.maxX - box.minX) / (box.maxX - box.minX);
    out.areaN = d.n;
    const painted = new Uint8Array(AREA_GRID * AREA_GRID);
    paintDab(painted, 0.5, 0.2, 0.14, r.buffer.aspect, false);
    const paint = at(9, { area: { ...base.area, shape: "paint", paint: encodePaint(painted) }, angle: Math.PI / 2, spread: 0, noise: 0, distance: 0.3 });
    const dp = diffMass(clean, paint, 30);
    out.paintMaxY = (dp.maxY - box.minY) / (box.maxY - box.minY);
    out.paintN = dp.n;
    out.paintNone = change(at(9, { area: { ...base.area, shape: "paint", paint: "" } }));
    env.dispersion = { ...base };
    env.dispersion.area = base.area;
    r.time = 9;
    const url = toDataUrl(r.renderer.capture(frame(r, 0, false)));
    return { ...out, url };
  },
  info() {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2")!;
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : "?", pointSize: Array.from(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array) };
  },

  async basic() {
    const r = await rig({ count: 12000, width: 480, height: 360 });
    settle(r, 6);
    const img = snapshot(r);
    const s = stats(img);
    const url = toDataUrl(img);
    cleanup(r);
    return { ...s, url };
  },

  /** GPU simulation, read back, versus the CPU formation mirror — every formation mode. */
  async parity() {
    const results: Record<string, { max: number; mean: number; eMax: number }> = {};
    for (const mode of FORMATION_MODES) {
      for (const scatter of ["sphere", "box"] as const) {
        const r = await rig({ count: 2500, width: 64, height: 64 });
        const L = r.layer;
        L.formation = { ...L.formation, mode, progress: 0.42, stagger: 0.4, staggerBy: scatter === "box" ? "luma" : "radial", scatterShape: scatter, strength: 1.3, randomness: 0.7, turns: 1.5, easing: "inOutCubic", start: [0.1, -0.05, 0], direction: [-1, 0.3, 0] };
        L.transform = { x: 0.1, y: -0.05, z: 0.02, scale: 0.9, rotation: 0.3, flipX: true, flipY: false };
        r.project.physics = { ...r.project.physics, drag: 0, friction: 0, damping: 0 };
        r.renderer.resetSimulation();
        settle(r, 900);
        const gpu = r.renderer.readSim(L.id);
        const b = r.buffer, n = b.count;
        let max = 0, sum = 0, eMax = 0;
        const t = L.transform;
        for (let i = 0; i < n; i++) {
          const x = b.x[i] * (t.flipX ? -1 : 1), y = b.y[i] * (t.flipY ? -1 : 1);
          const z = depthToZ(b.depth[i], L.depth, x, y, b.rand[i * 3 + 2]);
          const c = Math.cos(t.rotation), s = Math.sin(t.rotation);
          const home: [number, number, number] = [(x * c - y * s) * t.scale + t.x, (x * s + y * c) * t.scale + t.y, z * t.scale + t.z];
          const p = { home, rand: [b.rand[i * 3], b.rand[i * 3 + 1], b.rand[i * 3 + 2]] as [number, number, number], group: b.group[i], luma: b.luma[i], depth: b.depth[i], edge: b.edge[i] };
          const env = { aspect: b.aspect, depthScatter: 0 };
          const e = localProgress(L.formation, L.formation.progress, p, env);
          const want = formationTarget(L.formation, e, p, env);
          const err = Math.hypot(gpu[i * 8] - want[0], gpu[i * 8 + 1] - want[1], gpu[i * 8 + 2] - want[2]);
          max = Math.max(max, err); sum += err; eMax = Math.max(eMax, Math.abs(gpu[i * 8 + 3] - e));
        }
        results[`${mode}/${scatter}`] = { max, mean: sum / n, eMax };
        cleanup(r);
      }
    }
    return results;
  },

  async formationVisual() {
    const r = await rig({ count: 10000, width: 360, height: 270 });
    const out: Record<string, { lit: number; url: string }> = {};
    for (const p of [0, 0.5, 1]) {
      r.layer.formation.progress = p;
      settle(r, 240);
      const img = snapshot(r);
      out[String(p)] = { lit: stats(img).lit, url: toDataUrl(img) };
    }
    cleanup(r);
    return out;
  },

  async deformers() {
    // Seen from a slight angle: depth-only deformers (fold, ...) change nothing in a straight-on view of a flat picture.
    const r = await rig({ count: 8000, width: 200, height: 150, mode: "3d" });
    r.project.camera.yaw = 0.5; r.project.camera.pitch = 0.3;
    r.camera.apply(r.project.camera);
    settle(r, 4);
    const base = snapshot(r);
    const out: Record<string, { diff: number; lit: number; nan: number }> = {};
    for (const type of DEFORMER_TYPES) {
      r.layer.deformers = [{ id: "d1", type, enabled: true, strength: 0.9, frequency: 3, amplitude: 0.2, speed: 1, direction: [1, 0.4, 0.2], radius: 1.6, falloff: 1, offset: [0, 0, 0], phase: 0.4, scale: 1, distortion: 0.5, iterations: 3 }];
      r.time = 2.5;
      const img = snapshot(r);
      const s = stats(img);
      out[type] = { diff: diff(base, img), lit: s.lit, nan: s.nan };
    }
    r.layer.deformers = [];
    cleanup(r);
    return out;
  },

  /**
   * For every deformer type: which parameters really change the picture. The panel (ui/deformerControls.ts) only shows the parameters
   * a type reads, so this checks both directions: every shown slider does something, and nothing that is hidden does.
   */
  async deformerParams() {
    const r = await rig({ count: 9000, width: 220, height: 160, mode: "3d" });
    r.project.camera.yaw = 0.5; r.project.camera.pitch = 0.3;
    r.camera.apply(r.project.camera);
    settle(r, 4);
    const base = { id: "d1", type: "waveH", enabled: true, strength: 0.9, frequency: 3, amplitude: 0.2, speed: 1, direction: [1, 0.4, 0.2], radius: 1.6, falloff: 1, offset: [0, 0, 0], phase: 0.4, scale: 1, distortion: 0, iterations: 3 };
    const changes: Record<string, Record<string, unknown>> = {
      strength: { strength: 0.3 }, frequency: { frequency: 6.5 }, amplitude: { amplitude: 0.45 }, speed: { speed: 3 }, phase: { phase: 2.1 },
      radius: { radius: 0.5 }, falloff: { falloff: 3 }, scale: { scale: 2.5 }, iterations: { iterations: 1 }, distortion: { distortion: 0.9 },
      direction: { direction: [0.1, 1, 0.9] }, centre: { offset: [0.5, 0.3, 0.2] },
    };
    const render = (d: object) => { r.layer.deformers = [d as never]; r.time = 2.5; return snapshot(r); };
    const out: Record<string, { effective: string[]; shown: string[] }> = {};
    for (const type of DEFORMER_TYPES) {
      const b = { ...base, type };
      const baseImg = render(b);
      const effective: string[] = [];
      for (const [name, change] of Object.entries(changes)) if (diff(baseImg, render({ ...b, ...change })) > 0.012) effective.push(name);
      const c = deformerControls(type);
      out[type] = { effective, shown: [...c.keys, ...(c.direction ? ["direction"] : []), ...(c.centre ? ["centre"] : [])] };
    }
    r.layer.deformers = [];
    cleanup(r);
    return out;
  },


  /**
   * The emitter, end to end on the GPU: the image starts clean, the stream grows, flies where it is told to, vanishes at the end of
   * life, and is a pure function of time (rewinding gives identical frames). Also level of detail and the strict direction bounds.
   */
  async emitter() {
    const r = await rig({ count: 9000, width: 320, height: 240 });
    const base = giveEmitter(r, { style: "stream", direction: "angle", angle: Math.PI, spread: 0.3, reach: 1.2, life: 2, lifeVariation: 0.2, delay: 0.5, ramp: 2, turbulence: 0.1, opacity: 1 });
    const settleT = emitterSettleTime(base);
    const clean = renderAt(r, settleT, false);
    const out: Record<string, unknown> = {};
    const growth: number[] = [];
    // The clean image is the same picture at any time here (no micro-motion), so compare each emitter frame with the emitter-off frame at the same time.
    out.atStart = diff(renderAt(r, 0, false), renderAt(r, 0));
    out.beforeDelay = diff(renderAt(r, 0.45, false), renderAt(r, 0.45));
    for (const t of [1.4, 2.4, 3.4, settleT]) growth.push(diff(renderAt(r, t, false), renderAt(r, t)));
    out.growth = growth;
    out.settleT = settleT;
    const shot = renderAt(r, settleT);
    out.url = toDataUrl(shot);
    out.cleanUrl = toDataUrl(clean);

    // Direction: the changed area's centre moves to the side the stream flies to.
    const box = litBox(clean);
    const dirs: Record<string, { dx: number; dy: number }> = {};
    for (const [name, angle] of Object.entries({ right: 0, up: Math.PI / 2, left: Math.PI, down: (3 * Math.PI) / 2 })) {
      giveEmitter(r, { ...base, angle, spread: 0.15, direction: "angle", facing: 0.8 });
      const m = diffMass(clean, renderAt(r, settleT));
      dirs[name] = { dx: m.cx - box.cx, dy: m.cy - box.cy };
    }
    out.dirs = dirs;

    // Radial: the changed area is spread on both sides of the image centre (not pushed to one side).
    giveEmitter(r, { ...base, direction: "radial", spread: 0.3 });
    const radial = diffMass(clean, renderAt(r, settleT));
    out.radial = { dx: radial.cx - box.cx, dy: radial.cy - box.cy, w: radial.maxX - radial.minX, imgW: box.maxX - box.minX };

    // Vanish: a burst is gone once its particles' life is over, and the image is exactly the clean image again.
    giveEmitter(r, { style: "burst", prewarm: true, period: 6, life: 1.5, lifeVariation: 0, direction: "radial", reach: 1, spread: 3.14 });
    out.burst = { during: diff(clean, renderAt(r, 1.0)), gap: diff(clean, renderAt(r, 3.5)), next: diff(clean, renderAt(r, 6.9)) };

    // Stateless: the same time always gives the same pixels, whatever was rendered before.
    giveEmitter(r, base);
    const h = (t: number) => frameSummary(renderAt(r, t)).hash;
    const a = h(5), b = h(2), c = h(5), d = h(2.0001);
    out.rewind = { same: a === c, differs: a !== b, near: d !== b };

    // Level of detail: fewer pool particles are drawn, the stream keeps its look.
    renderAt(r, settleT, true, 1); const full = r.renderer.stats.particles;
    const fullImg = renderAt(r, settleT, true, 1);
    renderAt(r, settleT, true, 0.5); const half = r.renderer.stats.particles;
    const halfImg = renderAt(r, settleT, true, 0.5);
    out.lod = { full, half, drift: diff(fullImg, halfImg), meanFull: stats(fullImg).mean, meanHalf: stats(halfImg).mean, pool: r.renderer.emitterPoolSize(r.layer.id) };

    // Bounds: a stream that flies left with no spread/jitter/turbulence/wind never lands to the right of the image and never
    // travels further than its reach (plus the particle size).
    const ppu = pixelsPerUnit(r);
    const reach = 0.5;
    giveEmitter(r, { style: "stream", direction: "angle", angle: Math.PI, spread: 0, jitter: 0, turbulence: 0, speedVariation: 0, reach, life: 1.5, lifeVariation: 0, prewarm: true, drag: 0 });
    const m = diffMass(clean, renderAt(r, 4.2), 18);
    out.bounds = { overRight: m.maxX - box.maxX, overLeft: box.minX - m.minX, allowedLeft: reach * ppu, overTop: box.minY - m.minY, overBottom: m.maxY - box.maxY, ppu };
    cleanup(r);
    return out;
  },

  /** Colour pipeline parity: emitted dust follows the layer's colour mode, glow and size settings. */
  async emitterLook() {
    const r = await rig({ count: 9000, width: 320, height: 240 });
    giveEmitter(r, { direction: "radial", prewarm: true, life: 2, reach: 1.2, spread: 3.14 });
    const t = 3.3;
    const out: Record<string, number> = {};
    const plain = renderAt(r, t);
    r.layer.appearance.colorMode = "mono"; r.layer.appearance.mono = "#00ff88"; r.layer.appearance.colorBlend = 1;
    out.mono = diff(plain, renderAt(r, t));
    r.layer.appearance.colorMode = "original";
    r.layer.appearance.shape = "square";
    out.shape = diff(plain, renderAt(r, t));
    r.layer.appearance.shape = "circle";
    r.layer.appearance.glow = 0.9; r.layer.appearance.glowRadius = 2;
    out.glow = diff(plain, renderAt(r, t));
    r.layer.appearance.glow = 0;
    r.layer.opacity = 0.4;
    out.opacity = diff(plain, renderAt(r, t));
    r.layer.opacity = 1;
    r.layer.deformers = [{ id: "d1", type: "waveH", enabled: true, strength: 0.9, frequency: 3, amplitude: 0.25, speed: 1, direction: [1, 0, 0], radius: 1.6, falloff: 1, offset: [0, 0, 0], phase: 0, scale: 1, distortion: 0, iterations: 3 }];
    out.deformer = diff(plain, renderAt(r, t));
    r.layer.deformers = [];
    cleanup(r);
    return out;
  },

  /**
   * Which emitter controls matter. The tab (ui/emitterControls.ts) shows only the controls relevant to the current state; this renders
   * every control changed from several base states and checks that shown ⇔ effective, so no slider is dead and none is hidden by mistake.
   */
  async emitterParams() {
    // Each change moves a control to a clearly different value (and, for choices, to a different choice than the base state's).
    const changesFor = (b: Emitter): Record<string, Partial<Emitter>> => ({
      style: { style: b.style === "ripple" ? "stream" : "ripple" }, life: { life: b.life + 1.8 }, lifeVariation: { lifeVariation: b.lifeVariation > 0.5 ? 0 : 0.95 },
      period: { period: b.period + 4 }, wave: { wave: b.wave > 0.4 ? 0.1 : 0.9 }, delay: { delay: b.delay + 1.4 }, ramp: { ramp: b.ramp + 3 }, prewarm: { prewarm: !b.prewarm },
      intensity: { intensity: 0.35 }, count: { count: b.count * 2 }, source: { source: b.source === "bright" ? "dark" : "bright" }, facing: { facing: b.facing > 0.3 ? 0 : 1 },
      direction: { direction: b.direction === "angle" ? "radial" : "angle" }, angle: { angle: b.angle + 1.3 }, elevation: { elevation: 0.9 }, spread: { spread: b.spread + 1.1 },
      reverse: { reverse: !b.reverse }, reach: { reach: b.reach * 0.45 }, speedVariation: { speedVariation: b.speedVariation > 0.5 ? 0 : 1 }, drag: { drag: 4 },
      "wind.0": { wind: [0.8, 0, 0] }, "wind.1": { wind: [0, 0.8, 0] }, "wind.2": { wind: [0, 0, 1.5] }, gravity: { gravity: 1.2 }, turbulence: { turbulence: 1.4 },
      turbulenceScale: { turbulenceScale: 5 }, swirl: { swirl: 2.5 }, jitter: { jitter: 0.12 }, size: { size: b.size * 1.8 }, sizeStart: { sizeStart: 2.4 }, sizeEnd: { sizeEnd: 0 },
      sizeVariation: { sizeVariation: 1 }, opacity: { opacity: 0.35 }, fadeIn: { fadeIn: 0.45 }, fadeOut: { fadeOut: 1 }, streak: { streak: 0.9 }, twinkle: { twinkle: 1 },
      tintAmount: { tintAmount: b.tintAmount > 0.3 ? 0 : 0.9, tint: "#ff3300" }, tint: { tint: "#00ffaa" }, blend: { blend: "additive" },
    });
    const states: Record<string, { patch: Partial<Emitter>; mode: "2d" | "3d" }> = {
      "stream/angle": { patch: { style: "stream", direction: "angle", tintAmount: 0 }, mode: "2d" },
      "stream/angle/3d": { patch: { style: "stream", direction: "angle", tintAmount: 0 }, mode: "3d" },
      "burst/radial": { patch: { style: "burst", direction: "radial", tintAmount: 0, period: 3.5, life: 2.4 }, mode: "2d" },
      "sweep/edges": { patch: { style: "sweep", direction: "edges", wave: 0.6, tintAmount: 0, period: 3.5, life: 2.4 }, mode: "2d" },
      "ripple/radial": { patch: { style: "ripple", direction: "radial", wave: 0.6, tintAmount: 0, period: 3.5, life: 2.4 }, mode: "2d" },
      "prewarm/tinted": { patch: { style: "stream", direction: "angle", prewarm: true, tintAmount: 0.5, tint: "#ffaa00", turbulence: 0 }, mode: "2d" },
    };
    const out: Record<string, { effective: string[]; shown: string[]; weak: Record<string, number> }> = {};
    for (const [name, st] of Object.entries(states)) {
      const r = await rig({ count: 9000, width: 240, height: 180, mode: st.mode });
      if (st.mode === "3d") { r.project.camera.yaw = 0.5; r.project.camera.pitch = 0.3; r.camera.apply(r.project.camera); }
      const baseE: Partial<Emitter> = { reach: 1.3, life: 2.4, lifeVariation: 0.3, angle: Math.PI, spread: 0.5, turbulence: 0.3, size: 2.2, ...st.patch };
      const effective: string[] = [], weak: Record<string, number> = {};
      const e0 = giveEmitter(r, baseE);
      const shown = [...emitterControls(e0, st.mode === "3d")];
      // Two moments: while the stream is still growing in (where ramp and delay matter) and once it has settled.
      const times = [4.7, Math.max(7.5, emitterSettleTime(e0) + 0.3)];
      const baseImgs = times.map((t) => renderAt(r, t));
      for (const [id, patch] of Object.entries(changesFor(e0))) {
        giveEmitter(r, { ...baseE, ...patch });
        let d = 0;
        times.forEach((t, i) => { d = Math.max(d, diff(baseImgs[i], renderAt(r, t))); });
        weak[id] = +d.toFixed(4);
        if (d > 0.012) effective.push(id);
      }
      out[name] = { effective, shown, weak };
      cleanup(r);
    }
    return out;
  },

  async forces() {
    const out: Record<string, { dx: number; dy: number; dz: number; moved: number }> = {};
    for (const type of FORCE_TYPES) {
      const r = await rig({ count: 3000, width: 64, height: 64 });
      r.project.forces = [{ id: "f1", type, enabled: true, position: [0.2, 0, 0], direction: type === "gravity" ? [0, -1, 0] : type === "floor" ? [0, 1, 0] : [1, 0.2, 0], radius: 1.2, strength: 1.5, falloff: 1, speed: 1, influence: 1, animAmount: 0, animSpeed: 1, animPhase: 0, scale: 1.2 }];
      r.layer.formation.stiffness = 8;
      r.renderer.resetSimulation();
      settle(r, 3);
      const before = r.renderer.readSim(r.layer.id);
      settle(r, 90);
      const after = r.renderer.readSim(r.layer.id);
      let dx = 0, dy = 0, dz = 0, moved = 0;
      const n = r.buffer.count;
      for (let i = 0; i < n; i++) {
        const mx = after[i * 8] - before[i * 8], my = after[i * 8 + 1] - before[i * 8 + 1], mz = after[i * 8 + 2] - before[i * 8 + 2];
        dx += mx; dy += my; dz += mz; if (Math.hypot(mx, my, mz) > 0.01) moved++;
        if (!Number.isFinite(after[i * 8])) moved = -1e9;
      }
      out[type] = { dx: dx / n, dy: dy / n, dz: dz / n, moved: moved / n };
      cleanup(r);
    }
    return out;
  },

  async interaction() {
    const out: Record<string, { moved: number; finite: boolean }> = {};
    for (const mode of INTERACTION_MODES) {
      const r = await rig({ count: 3000, width: 64, height: 64 });
      r.project.interaction = { ...r.project.interaction, enabled: true, mode, radius: 1.2, strength: 2, falloff: 1 };
      settle(r, 3);
      const before = r.renderer.readSim(r.layer.id);
      r.pointers.count = 1;
      r.pointers.pos.set([0.1, 0, 0.1, 1]);
      r.pointers.vel.set([0.8, 0.2, 0, 1]);
      r.pointers.bursts.set([0, 0, 0, 0.05]);
      settle(r, 20);
      r.pointers.bursts[3] = -1;
      const during = r.renderer.readSim(r.layer.id);
      let moved = 0, finite = true;
      for (let i = 0; i < r.buffer.count; i++) {
        if (!Number.isFinite(during[i * 8])) finite = false;
        if (Math.hypot(during[i * 8] - before[i * 8], during[i * 8 + 1] - before[i * 8 + 1]) > 0.01) moved++;
      }
      out[mode] = { moved: moved / r.buffer.count, finite };
      cleanup(r);
    }
    return out;
  },

  async appearance() {
    const r = await rig({ count: 9000, width: 200, height: 150 });
    // A new project is a clean, still picture now; motion blur only shows on moving particles, so give this one some drifting dust.
    r.project.environment.dispersion.amount = 0.55;
    settle(r, 4);
    const base = snapshot(r);
    const out: Record<string, { diff: number; lit: number }> = {};
    for (const shape of SHAPES) {
      if (shape === "custom") continue;
      r.layer.appearance.shape = shape; r.layer.appearance.size = 3;
      const img = snapshot(r);
      out[`shape:${shape}`] = { diff: diff(base, img), lit: stats(img).lit };
    }
    r.layer.appearance.shape = "dust"; r.layer.appearance.size = 1.25;
    for (const mode of COLOR_MODES) {
      r.layer.appearance.colorMode = mode;
      const img = snapshot(r);
      out[`color:${mode}`] = { diff: diff(base, img), lit: stats(img).lit };
    }
    r.layer.appearance.colorMode = "original";
    for (const [k, v] of [["glow", 1.5], ["motionBlur", 0.8], ["colorAnimAmount", 1], ["hueShift", 0.3], ["saturation", 0], ["opacity", 0.4], ["brightness", 1.8], ["contrast", 1.8]] as const) {
      const keep = (r.layer.appearance as unknown as Record<string, number>)[k];
      (r.layer.appearance as unknown as Record<string, number>)[k] = v;
      r.time += 1;
      const img = snapshot(r);
      out[`param:${k}`] = { diff: diff(base, img), lit: stats(img).lit };
      (r.layer.appearance as unknown as Record<string, number>)[k] = keep;
    }
    r.layer.appearance.blend = "additive";
    out["blend:additive"] = { diff: diff(base, snapshot(r)), lit: 0 };
    r.layer.appearance.blend = "alpha";
    cleanup(r);
    return out;
  },

  async environment() {
    const r = await rig({ count: 9000, width: 240, height: 180 });
    r.project.render.postFx = true;
    settle(r, 4);
    const base = snapshot(r);
    const out: Record<string, { diff: number; lit: number }> = {};
    const e = r.project.environment as unknown as Record<string, number>;
    const tests: [string, string, number][] = [
      ["ambient", "ambientCount", 8000], ["background", "backgroundCount", 400], ["stream", "streamCount", 3000], ["bloom", "bloom", 1.5], ["haze", "haze", 0.6],
      ["blur", "blur", 0.7], ["grain", "grain", 0.8], ["fog", "fog", 0.7], ["scattering", "scattering", 0.7], ["vignette", "vignette", 0.8], ["trails", "trails", 0.8],
    ];
    for (const [name, key, value] of tests) {
      const keep = e[key];
      e[key] = value;
      if (name === "trails") { settle(r, 6); r.layer.formation.progress = 1; }
      if (name === "ambient" || name === "background" || name === "stream") r.project.environment.ambientOpacity = 0.9;
      const img = snapshot(r);
      out[name] = { diff: diff(base, img), lit: stats(img).lit };
      e[key] = keep;
    }
    r.project.environment.dispersion = { ...r.project.environment.dispersion, amount: 1 };
    out.dispersion = { diff: diff(base, snapshot(r)), lit: 0 };
    r.project.environment.dispersion.amount = 0;
    r.layer.motion.amount = 1.5;
    r.time = 3;
    out.microMotion = { diff: diff(base, snapshot(r)), lit: 0 };
    r.layer.motion.amount = 0;
    r.project.background = { mode: "transparent", color: "#000000", color2: "#000000" };
    const t = snapshot(r);
    let transparent = 0;
    for (let i = 3; i < t.data.length; i += 4) if (t.data[i] === 0) transparent++;
    out.transparent = { diff: 0, lit: transparent / (t.data.length / 4) };
    r.project.background = { mode: "gradient", color: "#101218", color2: "#3a4060" };
    out.gradient = { diff: diff(base, snapshot(r)), lit: 0 };
    cleanup(r);
    return out;
  },

  async camera3d() {
    const r = await rig({ count: 12000, width: 320, height: 240, mode: "3d" });
    r.layer.depth.strength = 1.2;
    settle(r, 4);
    const a = snapshot(r);
    r.camera.orbit(0.9, 0.2);
    const b = snapshot(r);
    r.camera.apply({ ...r.project.camera, projection: "orthographic" });
    r.camera.orbit(0.9, 0.2);
    const c = snapshot(r);
    r.project.light = { ...r.project.light, enabled: true, influence: 1 };
    const d = snapshot(r);
    cleanup(r);
    return { orbitDiff: diff(a, b), orthoDiff: diff(b, c), lightDiff: diff(c, d), urlA: toDataUrl(a), urlB: toDataUrl(b) };
  },

  async morph() {
    const r = await rig({ count: 5000, width: 200, height: 150 });
    const second = await sampleImage({ image: picture(60), sampling: r.layer.sampling, depth: r.layer.depth });
    const map = mapParticles(r.buffer, second.buffer, "spatial", 3);
    const aligned = alignTo(r.buffer, second.buffer, map, 3);
    r.renderer.setLayer({ id: r.layer.id, a: r.buffer, b: aligned, slotBase: 0 });
    settle(r, 4);
    const out: number[] = [];
    let prev = snapshot(r);
    const start = prev;
    for (const m of [0.25, 0.5, 0.75, 1]) {
      r.layer.morph.position = m;
      settle(r, 200);
      const img = snapshot(r);
      out.push(diff(prev, img)); prev = img;
    }
    const sim = r.renderer.readSim(r.layer.id);
    let ok = 0;
    for (let i = 0; i < aligned.count; i++) if (Math.hypot(sim[i * 8] - aligned.x[i], sim[i * 8 + 1] - aligned.y[i]) < 0.02) ok++;
    cleanup(r);
    return { steps: out, total: diff(start, prev), reachedTarget: ok / aligned.count };
  },

  async lod() {
    const r = await rig({ count: 20000, width: 240, height: 180 });
    settle(r, 4);
    const full = snapshot(r);
    const out: Record<string, { diff: number; lit: number; active: number }> = {};
    for (const f of [0.5, 0.25]) {
      for (let i = 0; i < 4; i++) r.renderer.render({ ...frame(r), fraction: f });
      const img = r.renderer.capture({ ...frame(r, 0, false), fraction: f });
      out[String(f)] = { diff: diff(full, img), lit: stats(img).lit, active: r.renderer.activeOf(r.layer.id) };
    }
    r.renderer.render({ ...frame(r), fraction: 1 });
    r.renderer.render({ ...frame(r), fraction: 1 });
    out.back = { diff: 0, lit: 0, active: r.renderer.activeOf(r.layer.id) };
    cleanup(r);
    return out;
  },

  async performance(count: number) {
    const r = await rig({ count, width: 640, height: 480 });
    r.layer.sampling.count = count;
    settle(r, 3);
    const t0 = performance.now();
    const N = 12;
    for (let i = 0; i < N; i++) r.renderer.render(frame(r));
    r.renderer.gl.finish();
    const ms = (performance.now() - t0) / N;
    const img = snapshot(r);
    const url = toDataUrl(img);
    cleanup(r);
    return { ms, lit: stats(img).lit, url };
  },

  /** Every built-in preset applied to the same picture: must render something, never NaN, and look different from the plain picture. */
  async presets() {
    const out: Record<string, { lit: number; nan: number; diff: number }> = {};
    const cell = { w: 220, h: 165 };
    const r = await rig({ count: 9000, width: cell.w, height: cell.h });
    settle(r, 4);
    const plain = snapshot(r);
    const sheet = document.createElement("canvas");
    const cols = 7, rows = Math.ceil(BUILTIN_PRESETS.length / cols);
    sheet.width = cols * cell.w; sheet.height = rows * cell.h;
    const sctx = sheet.getContext("2d")!;
    let i = 0;
    for (const preset of BUILTIN_PRESETS) {
      const applied = applyPreset(r.project, preset.patch);
      applied.layers[0].sampling = r.layer.sampling;           // keep the uploaded particles
      applied.layers[0].depth.method = r.layer.depth.method;
      r.project = applied;
      r.layer = applied.layers[0];
      r.project.render.postFx = true;
      r.camera.apply(applied.camera);
      r.time = 0;
      r.renderer.resetSimulation();
      r.pointers.count = 0;
      // What the runtime does for every layer: build and upload the launch-point pool of an enabled emitter (and drop it otherwise).
      const em = r.layer.emitter;
      r.renderer.setEmitterPool(r.layer.id, em.enabled ? buildEmitterPool(r.buffer, em, r.layer.sampling.seed) : null, emitterSourceKey(em));
      settle(r, 36, 1 / 30);
      if (em.enabled) r.time = Math.min(14, Math.max(r.time, emitterSettleTime(em)));   // emission presets are judged once their stream has built up
      const img = snapshot(r);
      const bgc = applied.background.color;
      const bg: [number, number, number] = [parseInt(bgc.slice(1, 3), 16), parseInt(bgc.slice(3, 5), 16), parseInt(bgc.slice(5, 7), 16)];
      const s = stats(img, bg);
      out[preset.id] = { lit: s.lit, nan: s.nan, diff: diff(plain, img) };
      const bmp = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
      const tmp = document.createElement("canvas"); tmp.width = img.width; tmp.height = img.height; tmp.getContext("2d")!.putImageData(bmp, 0, 0);
      sctx.drawImage(tmp, (i % cols) * cell.w, Math.floor(i / cols) * cell.h);
      sctx.fillStyle = "rgba(255,255,255,.85)"; sctx.font = "11px sans-serif"; sctx.fillText(preset.name, (i % cols) * cell.w + 6, Math.floor(i / cols) * cell.h + 14);
      i++;
    }
    const url = sheet.toDataURL("image/png");
    cleanup(r);
    return { out, url };
  },

  /** The whole pipeline through StudioRuntime: real asset decoding, sampling, morph chain, tweens, pointers, capture. */
  async runtimeFlow() {
    const canvas = document.createElement("canvas");
    canvas.style.width = "280px"; canvas.style.height = "210px";
    document.body.appendChild(canvas);
    const asset = await (async () => {
      const c = document.createElement("canvas"); c.width = 240; c.height = 180;
      const img = picture(0); c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), 240, 180), 0, 0);
      const blob: Blob = await new Promise((res) => c.toBlob((b) => res(b!), "image/png"));
      return loadImageAsset(blob, "synthetic.png");
    })();
    const text = rasterizeText("Hello", undefined, 800);
    const shape = rasterizeShape("heart");
    const project = defaultProject("2d");
    project.assets = [asset, text, shape];
    const layer = makeLayer("L", [asset.id, text.id, shape.id]);
    layer.sampling.count = 6000; layer.sampling.resolution = 200; layer.motion.amount = 0;
    project.layers = [layer]; project.activeLayer = layer.id;
    project.environment.ambientCount = 0; project.render.postFx = false;
    project.background = { mode: "solid", color: "#101218", color2: "#000000" };
    const rt = new StudioRuntime(canvas, project, { preserveDrawingBuffer: true });
    rt.resize(280, 210, 1);
    const states: string[] = [];
    rt.onLayerState = (_id, st) => states.push(st);
    rt.setProject(project);
    await rt.whenReady();
    for (let i = 0; i < 20; i++) rt.advance(1 / 60);
    const first = rt.capture();
    const res: Record<string, unknown> = { states, total: rt.totalParticles, assets: { w: asset.width, h: asset.height, textKind: text.kind, shapeKind: shape.kind, url: asset.dataUrl.slice(0, 22) } };
    res.firstLit = stats(first).lit;
    // morph to the text, then the heart
    const slots: number[] = [];
    for (const pos of [0.5, 1, 1.5, 2]) {
      rt.setProject({ ...project, layers: [{ ...layer, morph: { ...layer.morph, position: pos } }] });
      for (let i = 0; i < 120; i++) rt.advance(1 / 60);
      slots.push(rt.renderer.layerSlot(layer.id) ?? -1);
    }
    res.slots = slots;
    const heart = rt.capture();
    res.heartLit = stats(heart).lit;
    res.heartDiff = diff(first, heart);
    // formation tween: disassemble then assemble
    rt.setProject(project);
    rt.formTo(0, 0.3);
    for (let i = 0; i < 90; i++) rt.advance(1 / 60);
    const scattered = rt.capture();
    rt.formTo(1, 0.3);
    for (let i = 0; i < 180; i++) rt.advance(1 / 60);
    const formed = rt.capture();
    res.scatterDiff = diff(first, scattered); res.reformDiff = diff(first, formed);
    // pointer burst
    rt.pointers.setVirtual(1, [0, 0, 0], true);
    rt.pointers.burst([0, 0, 0]);
    for (let i = 0; i < 20; i++) rt.advance(1 / 60);
    res.pointerDiff = diff(formed, rt.capture());
    // camera animation overlay path + transparent export
    const t = rt.capture({ transparent: true });
    let clear = 0; for (let i = 3; i < t.data.length; i += 4) if (t.data[i] === 0) clear++;
    res.transparentFraction = clear / (t.data.length / 4);
    res.url = toDataUrl(heart);
    rt.dispose();
    canvas.remove();
    return res;
  },

  /**
   * The editor-side reference for the export parity test: the same deterministic stepping the Node side applies to the exported page
   * (seek 0, bake, clock 0, six fixed steps), returning a hash of the full frame and a 4x down-sampled copy.
   */
  async referenceFrame(projectJson: string, width: number, height: number, clock = 0) {
    const canvas = document.createElement("canvas");
    const rt = new StudioRuntime(canvas, parseProject(projectJson), { sampler: new MainThreadSampler(false) });
    rt.resize(width, height, 1);
    await rt.whenReady();
    rt.playback.seek(0);
    rt.bake();
    rt.clock = clock;
    for (let i = 0; i < 6; i++) rt.advance(1 / 60, { fraction: 1 });
    const img = rt.capture({ transparent: false });
    rt.dispose();
    return frameSummary(img);
  },

  /** still / sequence / video exports through export/capture.ts (the code behind the Export dialog). */
  async captureExports(projectJson: string) {
    const project = prepareExportProject(parseProject(projectJson), { countScale: 1 });
    const out: Record<string, unknown> = {};
    const decode = async (blob: Blob) => {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
      const g = c.getContext("2d")!; g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, bmp.width, bmp.height).data;
      let clear = 0, lit = 0;
      for (let i = 0; i < px.length; i += 4) { if (px[i + 3] === 0) clear++; else if (px[i] + px[i + 1] + px[i + 2] > 60) lit++; }
      return { w: bmp.width, h: bmp.height, clear: clear / (px.length / 4), lit: lit / (px.length / 4), bytes: blob.size, type: blob.type };
    };
    out.still = await decode(await renderStill(project, { width: 1000, height: 700, transparent: false, time: 0 }));
    out.stillTransparent = await decode(await renderStill(project, { width: 640, height: 480, transparent: true, time: 0 }));
    const frames: Blob[] = [];
    await renderSequence(project, { width: 320, height: 240, transparent: false, fps: 10, duration: 0.5 }, (_i, png) => { frames.push(png); });
    out.sequence = { frames: frames.length, first: await decode(frames[0]), last: await decode(frames[frames.length - 1]), differ: frames[0].size !== frames[frames.length - 1].size };
    const type = pickVideoType();
    if (type) {
      try {
        const v = await recordVideo(project, { width: 320, height: 240, transparent: false, fps: 10, duration: 0.6, bitrate: 2_000_000 });
        out.video = { type: v.type, bytes: v.blob.size };
      } catch (e) {
        out.video = { error: e instanceof Error ? e.message : String(e) };
      }
    } else {
      out.video = { unsupported: true };
    }
    return out;
  },

  normalizeCheck() {
    const p = normalizeProject(defaultProject("3d"));
    return { layers: p.layers.length };
  },
};

(window as unknown as { T: typeof T }).T = T;
