/**
 * WebGL2 renderer for Image Particle Studio.
 *
 * Per layer the GPU holds: static attributes (the sampled image), an optional second slot for morphing, and two
 * ping-pong simulation buffers (position + velocity) advanced by transform feedback. The vertex shader that draws the
 * particles applies the deformer stack, dispersion, micro-motion, colour and lighting, so there are no per-frame CPU loops
 * over particles. The scene is drawn into an offscreen target and composited with the post-processing chain.
 */
import { DISPERSE_STYLES, FORMATION_MODES, SCATTER_SHAPES, STAGGER_BY } from "../core/types";
import type { AreaMask, ImageProject, Layer } from "../core/types";
import { areaKey, bakeArea } from "../core/area";
import { easingId } from "../animation/easing";
import { STATIC_STRIDE, packStatic } from "../core/ParticleBuffer";
import type { ParticleBuffer } from "../core/ParticleBuffer";
import { fingerprint } from "../core/defaults";
import type { OrbitCamera } from "../../studio3d/camera";
import { Program, createContext } from "./GLUtil";
import { PostFx } from "./PostFx";
import { EMIT_VS, FIELD_FS, FIELD_VS, PARTICLE_FS, PARTICLE_VS, SIM_FS, SIM_VARYINGS, SIM_VS } from "./shaders";
import { activeCount } from "./quality";
import {
  COLOR_MODE_ID, SHAPE_ID, createDeformerPack, createEmitterPack, createForcePack, interactionId, lightVector, packDeformers, packEmitter, packForces, packPalette, parseColor,
} from "./uniformPacking";
import type { EmitterPool } from "../image/EmitterSources";
import type { PointerSnapshot } from "./uniformPacking";
import { MAX_PALETTE } from "./shaderChunks";

export interface LayerUpload {
  id: string;
  a: ParticleBuffer;
  /** Aligned morph target (same particle count as `a`). */
  b?: ParticleBuffer | null;
  /** Index, in the layer's asset chain, of the asset held in slot A. */
  slotBase: number;
}

export interface FrameInput {
  /** Project with the animation overlay already applied (animation/applyOverlay). */
  project: ImageProject;
  /** Animation clock in seconds (freezes while the timeline is paused). */
  time: number;
  /** Seconds of simulation to advance (real frame time, clamped inside). */
  dt: number;
  camera: OrbitCamera;
  pointers: PointerSnapshot;
  /** Level of detail, 0..1. */
  fraction: number;
  /** Force a transparent canvas regardless of the project's background. */
  transparent?: boolean;
}

export interface FrameStats { particles: number; layers: number; passes: number }

const SIM_STRIDE_BYTES = 32;
const STATIC_BYTES = STATIC_STRIDE * 4;
/** Side of the baked area-mask texture. */
const AREA_TEXTURE = 128;
const ATTRIBS = { aPos: 0, aR: 1, aN: 2, aCol: 3, bPos: 4, bR: 5, bN: 6, bCol: 7, sPos: 8, sVel: 9, aE: 10 };

interface GpuLayer {
  id: string;
  n: number;
  aspect: number;
  staticA: WebGLBuffer; colorA: WebGLBuffer;
  staticB: WebGLBuffer | null; colorB: WebGLBuffer | null;
  sim: [WebGLBuffer, WebGLBuffer];
  simVao: [WebGLVertexArrayObject, WebGLVertexArrayObject];
  drawVao: [WebGLVertexArrayObject, WebGLVertexArrayObject];
  cur: number;
  active: number;
  needsInit: boolean;
  slotBase: number;
  mean: [number, number, number];
}

/** GPU side of a layer's emitter: the launch-point pool (same static layout as the image) plus its outward normals. */
interface GpuEmitter {
  key: string;
  n: number;
  stat: WebGLBuffer; color: WebGLBuffer; extra: WebGLBuffer;
  vao: WebGLVertexArrayObject;
}

/** Average colour of a few thousand particles, used to tint the ambient dust. */
export function meanColorOf(b: ParticleBuffer): [number, number, number] {
  const n = b.count;
  if (n === 0) return [0.5, 0.5, 0.5];
  const step = Math.max(1, Math.floor(n / 4000));
  let r = 0, g = 0, bl = 0, w = 0;
  for (let i = 0; i < n; i += step) {
    const a = b.color[i * 4 + 3] / 255;
    r += b.color[i * 4] * a; g += b.color[i * 4 + 1] * a; bl += b.color[i * 4 + 2] * a; w += a;
  }
  w = Math.max(w, 1e-6);
  return [r / w / 255, g / w / 255, bl / w / 255];
}

let scratchStatic = new Float32Array(0);
let scratchColor = new Uint8Array(0);

export class ImageRenderer {
  readonly gl: WebGL2RenderingContext;
  private sim: Program;
  private draw: Program;
  private field: Program;
  private emit: Program;
  private post: PostFx;
  private layers = new Map<string, GpuLayer>();
  private emitters = new Map<string, GpuEmitter>();
  private shapeTextures = new Map<string, WebGLTexture>();
  private shapeLoading = new Set<string>();
  /** Per layer: the dispersion area baked to a small texture (rebuilt only when the mask or the image shape changes). */
  private areaTextures = new Map<string, { key: string; tex: WebGLTexture }>();
  private whiteTex: WebGLTexture;
  private dpr = 1;
  private cssW = 1; private cssH = 1;
  private lost = false;
  private readonly deformers = createDeformerPack();
  private readonly forces = createForcePack();
  private readonly emitPack = createEmitterPack();
  private readonly palette = new Float32Array(MAX_PALETTE * 3);
  readonly maxPointSize: number;
  stats: FrameStats = { particles: 0, layers: 0, passes: 0 };
  onContextLost: (() => void) | null = null;

  constructor(readonly canvas: HTMLCanvasElement, options: { preserveDrawingBuffer?: boolean } = {}) {
    const gl = createContext(canvas, { alpha: true, preserveDrawingBuffer: options.preserveDrawingBuffer });
    if (!gl) throw new Error("WebGL2 is not available");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", (e) => { e.preventDefault(); this.lost = true; this.onContextLost?.(); }, false);
    this.sim = new Program(gl, SIM_VS, SIM_FS, { name: "simulation", attribs: ATTRIBS, varyings: SIM_VARYINGS });
    this.draw = new Program(gl, PARTICLE_VS, PARTICLE_FS, { name: "particles", attribs: ATTRIBS });
    this.field = new Program(gl, FIELD_VS, FIELD_FS, { name: "ambient" });
    this.emit = new Program(gl, EMIT_VS, PARTICLE_FS, { name: "emitter", attribs: ATTRIBS });
    this.post = new PostFx(gl);
    const white = gl.createTexture();
    if (!white) throw new Error("Could not allocate texture");
    gl.bindTexture(gl.TEXTURE_2D, white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.whiteTex = white;
    const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE) as Float32Array;
    this.maxPointSize = range ? range[1] : 64;
    this.resize(canvas.clientWidth || canvas.width || 1, canvas.clientHeight || canvas.height || 1, 1);
  }

  get isLost(): boolean { return this.lost; }

  /** Sets the canvas backing size from CSS pixels and the device pixel ratio. */
  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW); this.cssH = Math.max(1, cssH); this.dpr = Math.max(0.25, dpr);
    this.canvas.width = Math.max(1, Math.round(this.cssW * this.dpr));
    this.canvas.height = Math.max(1, Math.round(this.cssH * this.dpr));
  }

  /* ───────────────────────────── layer data ───────────────────────────── */

  hasLayer(id: string): boolean { return this.layers.has(id); }
  layerSlot(id: string): number | undefined { return this.layers.get(id)?.slotBase; }
  layerCount(id: string): number { return this.layers.get(id)?.n ?? 0; }
  /** Width / height of the picture a layer's particles were sampled from (undefined until it has been sampled). */
  layerAspect(id: string): number | undefined { return this.layers.get(id)?.aspect; }
  layerMean(id: string): [number, number, number] | undefined { return this.layers.get(id)?.mean; }

  private upload(buffer: WebGLBuffer, color: WebGLBuffer, b: ParticleBuffer): void {
    const gl = this.gl;
    const n = b.count;
    if (scratchStatic.length < n * STATIC_STRIDE) scratchStatic = new Float32Array(Math.ceil(n * STATIC_STRIDE * 1.25));
    if (scratchColor.length < n * 4) scratchColor = new Uint8Array(Math.ceil(n * 4 * 1.25));
    packStatic(b, scratchStatic, scratchColor);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, scratchStatic.subarray(0, n * STATIC_STRIDE), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, color);
    gl.bufferData(gl.ARRAY_BUFFER, scratchColor.subarray(0, n * 4), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  private buildVaos(l: GpuLayer): void {
    const gl = this.gl;
    const bind = (vao: WebGLVertexArrayObject, simBuf: WebGLBuffer, withColor: boolean) => {
      gl.bindVertexArray(vao);
      const sa = l.staticA, sb = l.staticB ?? l.staticA, ca = l.colorA, cb = l.colorB ?? l.colorA;
      const f = (buf: WebGLBuffer, loc: number, offset: number) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STATIC_BYTES, offset);
      };
      f(sa, ATTRIBS.aPos, 0); f(sa, ATTRIBS.aR, 16); f(sa, ATTRIBS.aN, 32);
      f(sb, ATTRIBS.bPos, 0); f(sb, ATTRIBS.bR, 16); f(sb, ATTRIBS.bN, 32);
      if (withColor) {
        gl.bindBuffer(gl.ARRAY_BUFFER, ca); gl.enableVertexAttribArray(ATTRIBS.aCol); gl.vertexAttribPointer(ATTRIBS.aCol, 4, gl.UNSIGNED_BYTE, true, 4, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.enableVertexAttribArray(ATTRIBS.bCol); gl.vertexAttribPointer(ATTRIBS.bCol, 4, gl.UNSIGNED_BYTE, true, 4, 0);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, simBuf);
      gl.enableVertexAttribArray(ATTRIBS.sPos); gl.vertexAttribPointer(ATTRIBS.sPos, 4, gl.FLOAT, false, SIM_STRIDE_BYTES, 0);
      gl.enableVertexAttribArray(ATTRIBS.sVel); gl.vertexAttribPointer(ATTRIBS.sVel, 4, gl.FLOAT, false, SIM_STRIDE_BYTES, 16);
    };
    for (let i = 0; i < 2; i++) { bind(l.simVao[i], l.sim[i], false); bind(l.drawVao[i], l.sim[i], true); }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** Uploads (or replaces) a layer's particles. The simulation restarts from the formation target. */
  setLayer(up: LayerUpload): void {
    if (this.lost) return;
    const gl = this.gl;
    const n = up.a.count;
    let l = this.layers.get(up.id);
    if (l && l.n !== n) { this.removeLayer(up.id); l = undefined; }
    if (!l) {
      const mk = (): WebGLBuffer => { const b = gl.createBuffer(); if (!b) throw new Error("Could not allocate GPU buffer"); return b; };
      const mkv = (): WebGLVertexArrayObject => { const v = gl.createVertexArray(); if (!v) throw new Error("Could not allocate VAO"); return v; };
      l = {
        id: up.id, n, aspect: up.a.aspect, staticA: mk(), colorA: mk(), staticB: null, colorB: null, sim: [mk(), mk()],
        simVao: [mkv(), mkv()], drawVao: [mkv(), mkv()], cur: 0, active: 0, needsInit: true, slotBase: up.slotBase, mean: [0.5, 0.5, 0.5],
      };
      for (const s of l.sim) { gl.bindBuffer(gl.ARRAY_BUFFER, s); gl.bufferData(gl.ARRAY_BUFFER, n * SIM_STRIDE_BYTES, gl.DYNAMIC_COPY); }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      this.layers.set(up.id, l);
    }
    l.aspect = up.a.aspect;
    l.slotBase = up.slotBase;
    this.upload(l.staticA, l.colorA, up.a);
    l.mean = meanColorOf(up.a);
    if (up.b && up.b.count === n) {
      if (!l.staticB || !l.colorB) { l.staticB = gl.createBuffer(); l.colorB = gl.createBuffer(); }
      this.upload(l.staticB!, l.colorB!, up.b);
    } else if (l.staticB) {
      gl.deleteBuffer(l.staticB); gl.deleteBuffer(l.colorB);
      l.staticB = null; l.colorB = null;
    }
    this.buildVaos(l);
    l.needsInit = true;
    l.active = 0;
  }

  /** Replaces only the morph target of a layer (used when the playhead crosses into the next asset pair). */
  setMorphPair(id: string, a: ParticleBuffer, b: ParticleBuffer | null, slotBase: number): void {
    const l = this.layers.get(id);
    if (!l || a.count !== l.n) return;
    this.upload(l.staticA, l.colorA, a);
    const gl = this.gl;
    if (b && b.count === l.n) {
      if (!l.staticB || !l.colorB) { l.staticB = gl.createBuffer(); l.colorB = gl.createBuffer(); }
      this.upload(l.staticB!, l.colorB!, b);
    } else if (l.staticB) {
      gl.deleteBuffer(l.staticB); gl.deleteBuffer(l.colorB); l.staticB = null; l.colorB = null;
    }
    l.slotBase = slotBase;
    l.aspect = a.aspect;
    this.buildVaos(l);
  }

  private areaTexture(id: string, area: AreaMask, aspect: number): WebGLTexture {
    const gl = this.gl;
    const key = `${areaKey(area)}@${aspect.toFixed(3)}`;
    let entry = this.areaTextures.get(id);
    if (entry?.key === key) return entry.tex;
    if (!entry) {
      const tex = gl.createTexture();
      if (!tex) return this.whiteTex;
      entry = { key: "", tex };
      this.areaTextures.set(id, entry);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      for (const [p, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, v);
    }
    entry.key = key;
    gl.bindTexture(gl.TEXTURE_2D, entry.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, AREA_TEXTURE, AREA_TEXTURE, 0, gl.RED, gl.UNSIGNED_BYTE, bakeArea(area, aspect, AREA_TEXTURE));
    return entry.tex;
  }

  private dropAreaTexture(id: string): void {
    const entry = this.areaTextures.get(id);
    if (entry) this.gl.deleteTexture(entry.tex);
    this.areaTextures.delete(id);
  }

  removeLayer(id: string): void {
    this.dropAreaTexture(id);
    const l = this.layers.get(id);
    if (!l) return;
    const gl = this.gl;
    for (const b of [l.staticA, l.colorA, l.staticB, l.colorB, ...l.sim]) if (b) gl.deleteBuffer(b);
    for (const v of [...l.simVao, ...l.drawVao]) gl.deleteVertexArray(v);
    this.layers.delete(id);
    this.setEmitterPool(id, null, "");
  }

  /* ───────────────────────────── emitter pool ───────────────────────────── */

  /** Uploads (or, with null, frees) the launch-point pool of a layer's emitter. `key` identifies what it was built from. */
  setEmitterPool(id: string, pool: EmitterPool | null, key: string): void {
    const gl = this.gl;
    let g = this.emitters.get(id);
    if (!pool || pool.count < 1) {
      if (g) {
        gl.deleteBuffer(g.stat); gl.deleteBuffer(g.color); gl.deleteBuffer(g.extra); gl.deleteVertexArray(g.vao);
        this.emitters.delete(id);
      }
      return;
    }
    if (this.lost) return;
    if (!g) {
      const stat = gl.createBuffer(), color = gl.createBuffer(), extra = gl.createBuffer(), vao = gl.createVertexArray();
      if (!stat || !color || !extra || !vao) throw new Error("Could not allocate emitter buffers");
      g = { key, n: 0, stat, color, extra, vao };
      this.emitters.set(id, g);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, g.stat); gl.bufferData(gl.ARRAY_BUFFER, pool.stat.subarray(0, pool.count * STATIC_STRIDE), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.color); gl.bufferData(gl.ARRAY_BUFFER, pool.color.subarray(0, pool.count * 4), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.extra); gl.bufferData(gl.ARRAY_BUFFER, pool.extra.subarray(0, pool.count * 4), gl.STATIC_DRAW);
    gl.bindVertexArray(g.vao);
    const f = (buf: WebGLBuffer, loc: number, offset: number) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STATIC_BYTES, offset);
    };
    f(g.stat, ATTRIBS.aPos, 0); f(g.stat, ATTRIBS.aR, 16); f(g.stat, ATTRIBS.aN, 32);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.color); gl.enableVertexAttribArray(ATTRIBS.aCol); gl.vertexAttribPointer(ATTRIBS.aCol, 4, gl.UNSIGNED_BYTE, true, 4, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.extra); gl.enableVertexAttribArray(ATTRIBS.aE); gl.vertexAttribPointer(ATTRIBS.aE, 4, gl.FLOAT, false, 16, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    g.n = pool.count;
    g.key = key;
  }

  /** The key the layer's pool was built from (undefined when it has none). */
  emitterKey(id: string): string | undefined { return this.emitters.get(id)?.key; }
  emitterPoolSize(id: string): number { return this.emitters.get(id)?.n ?? 0; }

  /** Marks every layer for re-initialisation (reset after a big parameter jump or "bake"). */
  resetSimulation(): void { for (const l of this.layers.values()) { l.needsInit = true; l.active = 0; } }

  /** Test/debug: the current simulation state (pos.xyz + formation amount, vel.xyz + 0) of the active particles. */
  readSim(id: string): Float32Array {
    const l = this.layers.get(id);
    if (!l) return new Float32Array(0);
    const gl = this.gl;
    const out = new Float32Array(l.active * 8);
    gl.bindBuffer(gl.ARRAY_BUFFER, l.sim[l.cur]);
    gl.getBufferSubData(gl.ARRAY_BUFFER, 0, out);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    return out;
  }

  activeOf(id: string): number { return this.layers.get(id)?.active ?? 0; }

  /* ───────────────────────────── custom shape glyphs ───────────────────────────── */

  private shapeTexture(url: string): WebGLTexture {
    if (!url) return this.whiteTex;
    const key = fingerprint(url);
    const have = this.shapeTextures.get(key);
    if (have) return have;
    if (!this.shapeLoading.has(key) && typeof Image !== "undefined") {
      this.shapeLoading.add(key);
      const img = new Image();
      img.onload = () => {
        if (this.lost) return;
        const size = 128;
        const c = document.createElement("canvas");
        c.width = size; c.height = size;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;
        const fit = Math.min(size / img.width, size / img.height);
        ctx.drawImage(img, (size - img.width * fit) / 2, (size - img.height * fit) / 2, img.width * fit, img.height * fit);
        const data = ctx.getImageData(0, 0, size, size);
        let hasAlpha = false;
        for (let i = 3; i < data.data.length; i += 4) if (data.data[i] < 250) { hasAlpha = true; break; }
        // Glyphs without transparency use their luminance as the mask (bright = solid).
        for (let i = 0; i < data.data.length; i += 4) {
          const lum = (0.2126 * data.data[i] + 0.7152 * data.data[i + 1] + 0.0722 * data.data[i + 2]) / 255;
          data.data[i + 3] = Math.round(data.data[i + 3] * (hasAlpha ? 1 : lum));
          data.data[i] = data.data[i + 1] = data.data[i + 2] = 255;
        }
        const gl = this.gl;
        const tex = gl.createTexture();
        if (!tex) return;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.shapeTextures.set(key, tex);
      };
      img.src = url;
    }
    return this.whiteTex;
  }

  /* ───────────────────────────── simulation ───────────────────────────── */

  private prepareSim(l: GpuLayer, L: Layer, P: ImageProject, time: number): void {
    const s = this.sim.use();
    const f = L.formation, d = L.depth, t = L.transform, ph = P.physics, it = P.interaction;
    const m3 = P.mode === "3d";
    s.f1("uTime", time);
    s.f1("uProgress", f.progress);
    s.f1("uRecovery", it.recovery);
    s.f4("uFormA", Math.max(0, FORMATION_MODES.indexOf(f.mode)), f.fade, easingId(f.easing), f.stagger);
    s.f4("uFormB", Math.max(0, STAGGER_BY.indexOf(f.staggerBy)), f.strength, f.randomness, f.turns);
    s.f4("uFormC", f.direction[0], f.direction[1], f.direction[2], Math.max(0, SCATTER_SHAPES.indexOf(f.scatterShape)));
    s.f4("uFormD", f.start[0], f.start[1], f.start[2], f.groupCount);
    s.f4("uEnv", l.aspect, m3 ? 1 : 0, 0, 0);
    s.f4("uXf", t.x, t.y, t.z, t.scale);
    s.f4("uXf2", t.rotation, t.flipX ? -1 : 1, t.flipY ? -1 : 1, 0);
    s.f4("uDepthA", d.strength, d.invert ? 1 : 0, d.offset, d.rangeMin);
    s.f4("uDepthB", d.rangeMax, d.thickness, d.falloff, d.distortion);
    const m = Math.min(1, Math.max(0, L.morph.position - l.slotBase));
    s.f4("uMorph", this.hasMorph(l) ? m : 0, L.morph.artistic, ["direct", "arc", "swirl", "burst"].indexOf(L.morph.path), 0);
    const stiffness = Math.max(0, f.stiffness);
    s.f4("uPhys", stiffness, f.damping + ph.damping, ph.drag, ph.friction);
    s.f4("uPhys2", ph.maxSpeed, ph.restitution, ph.enabled ? 1 : 0, 0.35 * Math.max(stiffness, 12));
    packForces(P.forces, this.forces);
    s.i1("uForceN", this.forces.n);
    s.v4("uFA", this.forces.A); s.v4("uFB", this.forces.B); s.v4("uFC", this.forces.C); s.v4("uFD", this.forces.D);
  }

  private hasMorph(l: GpuLayer): boolean { return l.staticB !== null; }

  private setPointerUniforms(P: ImageProject, ptr: PointerSnapshot, camera: OrbitCamera): void {
    const s = this.sim;
    const it = P.interaction;
    const n = it.enabled ? Math.min(ptr.count, Math.max(1, it.maxPointers)) : 0;
    s.i1("uPtrN", n);
    s.v4("uPtr", ptr.pos); s.v4("uPtrV", ptr.vel);
    s.f4("uI0", interactionId(it.mode), it.radius, it.strength, it.falloff);
    s.f4("uI1", it.speed, it.influence, 0, 0);
    s.v4("uBurst", it.enabled && it.burst ? ptr.bursts : EMPTY_BURSTS);
    const f = camera.forward();
    s.f3("uViewDir", f[0], f[1], f[2]);
  }

  private runSim(l: GpuLayer, first: number, count: number, dt: number, init: boolean, both: boolean): void {
    if (count <= 0) return;
    const gl = this.gl;
    this.sim.f1("uDt", dt);
    this.sim.f1("uInit", init ? 1 : 0);
    gl.enable(gl.RASTERIZER_DISCARD);
    const targets = both ? [0, 1] : [1 - l.cur];
    for (const w of targets) {
      gl.bindVertexArray(l.simVao[1 - w]);
      gl.bindBufferRange(gl.TRANSFORM_FEEDBACK_BUFFER, 0, l.sim[w], first * SIM_STRIDE_BYTES, count * SIM_STRIDE_BYTES);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, first, count);
      gl.endTransformFeedback();
    }
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.disable(gl.RASTERIZER_DISCARD);
    if (!both) l.cur = 1 - l.cur;
  }

  /* ───────────────────────────── frame ───────────────────────────── */

  render(frame: FrameInput): FrameStats {
    const gl = this.gl;
    if (this.lost) return this.stats;
    const P = frame.project;
    const cam = frame.camera;
    const W = this.canvas.width, H = this.canvas.height;
    const scale = Math.max(0.25, Math.min(2, P.render.renderScale));
    const sw = Math.max(2, Math.round(W * scale)), sh = Math.max(2, Math.round(H * scale));
    this.post.resize(sw, sh, W, H);
    cam.updateMatrices(W / H);
    const dt = Math.min(1 / 30, Math.max(0, frame.dt));
    const substeps = Math.max(1, Math.min(4, Math.round(P.physics.substeps)));
    let particles = 0, visible = 0, passes = 0;

    // 1) simulation
    for (const L of P.layers) {
      const l = this.layers.get(L.id);
      if (!l || !L.visible) continue;
      const want = activeCount(l.n, frame.fraction);
      this.prepareSim(l, L, P, frame.time);
      this.setPointerUniforms(P, frame.pointers, cam);
      if (l.needsInit) {
        this.runSim(l, 0, want, 0, true, true);
        l.active = want; l.needsInit = false;
      } else if (want > l.active) {
        this.runSim(l, l.active, want - l.active, 0, true, true);
        l.active = want;
      } else if (want < l.active) {
        l.active = want;
      }
      for (let i = 0; i < substeps; i++) this.runSim(l, 0, l.active, dt / substeps, false, false);
    }

    // 2) scene
    this.post.beginScene();
    const target = this.post.sceneTarget;
    gl.viewport(0, 0, target.width, target.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    const bg = parseColor(P.background.color, [0.95, 0.95, 0.93]);
    const bg2 = parseColor(P.background.color2, [0.85, 0.85, 0.83]);
    const transparent = frame.transparent ?? P.background.mode === "transparent";
    const bgLuma = 0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2];

    const env = P.environment;
    const lead = P.layers.find((x) => this.layers.has(x.id) && x.visible);
    const leadGpu = lead ? this.layers.get(lead.id) : undefined;
    const aspect = leadGpu?.aspect ?? 1;
    let sr = 0, sg = 0, sb = 0, sn = 0;
    for (const L of P.layers) {
      const l = this.layers.get(L.id);
      if (!l || !L.visible) continue;
      sr += l.mean[0]; sg += l.mean[1]; sb += l.mean[2]; sn++;
    }
    const mean: [number, number, number] = sn ? [sr / sn, sg / sn, sb / sn] : [0.5, 0.5, 0.5];
    const contrast: [number, number, number] = bgLuma > 0.5 ? [0.08, 0.09, 0.12] : [0.92, 0.94, 1];
    const tint: [number, number, number] = [0, 1, 2].map((i) => contrast[i] * 0.55 + mean[i] * 0.45) as [number, number, number];

    const drawFields = (kind: 0 | 1 | 2, count: number): void => {
      if (count < 1) return;
      const f = this.field.use();
      f.m4("uViewProj", cam.viewProj);
      f.f4("uCam", cam.ortho ? 1 : 0, cam.pixelScale(target.height), cam.distance, target.height / this.cssH);
      f.f2("uViewport", target.width, target.height);
      f.f1("uTime", frame.time);
      f.i1("uKind", kind);
      const m3 = P.mode === "3d";
      const spread = env.ambientSpread;
      f.f4("uF0", aspect * spread, spread, m3 ? 0.9 * spread : 0.05, env.ambientDrift * env.movementIntensity);
      const opacity = kind === 0 ? env.ambientOpacity : kind === 1 ? env.backgroundOpacity : env.ambientOpacity * 0.8 + 0.2;
      f.f4("uF1", kind === 0 ? env.ambientSize : 1, opacity, env.streamSpeed, env.streamAngle);
      f.f4("uF2", env.streamLength, kind * 17 + 3, 0, 0);
      f.f3("uFColor", tint[0], tint[1], tint[2]);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.post.bindVao();
      gl.drawArrays(gl.POINTS, 0, Math.min(count, 600_000));
      passes++;
    };
    const lodField = Math.sqrt(Math.min(1, Math.max(0.15, frame.fraction)));
    drawFields(1, Math.round(env.backgroundCount * lodField));

    for (const L of P.layers) {
      const l = this.layers.get(L.id);
      if (!l || !L.visible || l.active <= 0) continue;
      this.drawLayer(l, L, P, frame, target.width, target.height, aspect);
      particles += l.active; visible++; passes++;
      const emitted = this.drawEmitter(l, L, P, frame, target.width, target.height, aspect);
      if (emitted > 0) { particles += emitted; passes++; }
    }
    drawFields(0, Math.round(env.ambientCount * lodField));
    drawFields(2, Math.round(env.streamCount * lodField));
    gl.bindVertexArray(null);

    // 3) post + present
    const lv = lightVector(P.light.azimuth, P.light.elevation);
    const lp: [number, number, number] = [0, 0, 0];
    cam.project(cam.target[0] + lv[0] * 3, cam.target[1] + lv[1] * 3, cam.target[2] + lv[2] * 3, lp);
    const lc = parseColor(P.light.color);
    this.post.finish({
      enabled: P.render.postFx, transparent, bg, bg2, gradient: P.background.mode === "gradient",
      bloom: env.bloom, bloomThreshold: env.bloomThreshold, bloomRadius: env.bloomRadius, blur: env.blur, haze: env.haze,
      hazeColor: parseColor(env.hazeColor), vignette: env.vignette, grain: env.grain, scattering: env.scattering, trails: env.trails,
      rayColor: lc, lightUv: [lp[0] * 0.5 + 0.5, lp[1] * 0.5 + 0.5], time: frame.time, aspect: W / H,
    });
    passes += 3;
    gl.bindVertexArray(null);
    this.stats = { particles, layers: visible, passes };
    return this.stats;
  }

  /** Uniforms shared by the image particles and the emitted ones (camera, size, colour pipeline, deformers, shape). Names a program lacks are ignored. */
  private setLookUniforms(p: Program, l: GpuLayer, L: Layer, P: ImageProject, frame: FrameInput, sw: number, sh: number, leadAspect: number): void {
    const gl = this.gl;
    const cam = frame.camera;
    const a = L.appearance, mo = L.motion, d = L.depth, t = L.transform;
    const env = P.environment, disp = env.dispersion, light = P.light;
    const m3 = P.mode === "3d";
    p.m4("uViewProj", cam.viewProj); p.m4("uView", cam.view);
    const fw = cam.forward();
    p.f3("uViewDir", fw[0], fw[1], fw[2]);
    p.f4("uCam", cam.ortho ? 1 : 0, cam.pixelScale(sh), cam.distance, sh / this.cssH);
    p.f2("uViewport", sw, sh);
    p.f1("uTime", frame.time);
    p.f1("uSpacing", Math.sqrt((4 * l.aspect) / Math.max(1, l.active)) * t.scale);
    p.f1("uFade", L.formation.fade);
    p.f4("uXf", t.x, t.y, t.z, t.scale);
    p.f4("uAppA", a.size, a.sizeVariation, a.minPx, a.maxPx);
    p.f4("uAppB", L.opacity * a.opacity, a.brightness, a.contrast, a.saturation);
    p.f4("uAppC", a.hueShift, COLOR_MODE_ID[a.colorMode] ?? 0, a.colorVariation, a.colorBlend);
    p.f4("uAppD", a.quantizeLevels, a.glow, a.glowRadius, a.motionBlur);
    p.f4("uAppE", SHAPE_ID[a.shape] ?? 0, a.aspect, a.rotation, a.spin);
    p.f4("uAppF", a.softness, a.sharpness, a.colorAnimSpeed, a.colorAnimAmount);
    const k = env.movementIntensity;
    p.f4("uMotA", mo.amount * k, mo.speed, mo.scale, mo.floating);
    p.f4("uMotB", mo.oscillation, mo.drift, mo.random, mo.noise);
    p.f4("uMotC", mo.depthMovement, mo.breathing, 0, 0);
    p.f4("uDisp", disp.amount, disp.angle, disp.spread, disp.start);
    p.f4("uDispD", disp.animate ? 1 : 0, Math.max(0, DISPERSE_STYLES.indexOf(disp.style)), disp.cycle, disp.wave);
    p.f4("uDispE", disp.delay, disp.ramp, disp.gather ? 1 : 0, disp.area.shape === "all" ? 0 : 1);
    p.f4("uDispB", disp.edgeBias, disp.noise, disp.fade, disp.distance);
    p.f4("uDispC", l.aspect, m3 ? 1 : 0, leadAspect, 0);
    const lv = lightVector(light.azimuth, light.elevation);
    const lc = parseColor(light.color);
    p.f4("uLightA", light.enabled ? light.influence : 0, light.ambient, light.intensity, light.specular);
    p.f4("uLightB", lv[0], lv[1], lv[2], light.rim);
    p.f3("uLightColor", lc[0], lc[1], lc[2]);
    const m = Math.min(1, Math.max(0, L.morph.position - l.slotBase));
    p.f4("uMorph", this.hasMorph(l) ? m : 0, L.morph.colorFollow, d.strength * t.scale, d.invert ? 1 : 0);
    p.f4("uFog", env.fog, 0.2, 3.2, 0);
    const fc = parseColor(env.fogColor);
    p.f3("uFogColor", fc[0], fc[1], fc[2]);
    const n = packPalette(a.palette, this.palette);
    p.v3("uPal", this.palette);
    p.i1("uPalN", n);
    const mono = parseColor(a.mono);
    p.f3("uMono", mono[0], mono[1], mono[2]);
    packDeformers(L.deformers, this.deformers);
    p.i1("uDefN", this.deformers.n);
    p.v4("uDefA", this.deformers.A); p.v4("uDefB", this.deformers.B); p.v4("uDefC", this.deformers.C);
    p.v4("uDefD", this.deformers.D); p.v4("uDefE", this.deformers.E);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, a.shape === "custom" ? this.shapeTexture(a.customShapeUrl) : this.whiteTex);
    p.i1("uShapeTex", 0);
  }

  private drawLayer(l: GpuLayer, L: Layer, P: ImageProject, frame: FrameInput, sw: number, sh: number, leadAspect: number): void {
    const gl = this.gl;
    const p = this.draw.use();
    this.setLookUniforms(p, l, L, P, frame, sw, sh, leadAspect);
    const disp = P.environment.dispersion;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, disp.amount > 0.001 && disp.area.shape !== "all" ? this.areaTexture(L.id, disp.area, l.aspect) : this.whiteTex);
    p.i1("uAreaTex", 1);
    gl.activeTexture(gl.TEXTURE0);
    if (L.appearance.blend === "additive") gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(l.drawVao[l.cur]);
    gl.drawArrays(gl.POINTS, 0, l.active);
  }

  /** Draws the layer's emitted particles (one draw call, no simulation) and returns how many pool points were submitted. */
  private drawEmitter(l: GpuLayer, L: Layer, P: ImageProject, frame: FrameInput, sw: number, sh: number, leadAspect: number): number {
    const e = L.emitter;
    if (!e.enabled) return 0;
    const g = this.emitters.get(L.id);
    if (!g || g.n < 1) return 0;
    const gl = this.gl;
    const count = activeCount(g.n, frame.fraction);
    const p = this.emit.use();
    this.setLookUniforms(p, l, L, P, frame, sw, sh, leadAspect);
    const d = L.depth, t = L.transform;
    p.f4("uXf2", t.rotation, t.flipX ? -1 : 1, t.flipY ? -1 : 1, 0);
    p.f4("uDepthA", d.strength, d.invert ? 1 : 0, d.offset, d.rangeMin);
    p.f4("uDepthB", d.rangeMax, d.thickness, d.falloff, d.distortion);
    packEmitter(e, { is3d: P.mode === "3d", formation: L.formation.progress, seed: L.sampling.seed }, this.emitPack);
    p.v4("uEm", this.emitPack);
    if (e.blend === "additive") gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(g.vao);
    gl.drawArrays(gl.POINTS, 0, count);
    return count;
  }

  /** Renders `frame` and returns the presented pixels (un-premultiplied RGBA, top row first). */
  capture(frame: FrameInput): { width: number; height: number; data: Uint8ClampedArray } {
    const gl = this.gl;
    this.render(frame);
    const w = this.canvas.width, h = this.canvas.height;
    const raw = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const src = (h - 1 - y) * w * 4, dst = y * w * 4;
      for (let x = 0; x < w; x++) {
        const i = src + x * 4, o = dst + x * 4, a = raw[i + 3];
        if (a === 0) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
        const k = 255 / a;
        out[o] = Math.min(255, raw[i] * k); out[o + 1] = Math.min(255, raw[i + 1] * k); out[o + 2] = Math.min(255, raw[i + 2] * k); out[o + 3] = a;
      }
    }
    return { width: w, height: h, data: out };
  }

  dispose(): void {
    const gl = this.gl;
    for (const id of [...this.layers.keys()]) this.removeLayer(id);
    for (const id of [...this.emitters.keys()]) this.setEmitterPool(id, null, "");
    for (const t of this.shapeTextures.values()) gl.deleteTexture(t);
    for (const id of [...this.areaTextures.keys()]) this.dropAreaTexture(id);
    gl.deleteTexture(this.whiteTex);
    this.post.dispose();
    this.sim.dispose(); this.draw.dispose(); this.field.dispose(); this.emit.dispose();
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

const EMPTY_BURSTS = (() => { const a = new Float32Array(16); for (let i = 0; i < 4; i++) a[i * 4 + 3] = -1; return a; })();
