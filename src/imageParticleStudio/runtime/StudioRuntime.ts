/**
 * StudioRuntime: everything that turns an ImageProject into a living picture. The editor and the exported standalone
 * player both run this class, which is what makes an export reproduce the editor.
 *
 *  project ──▶ sampling (worker or main thread) ──▶ GPU buffers ──┐
 *  timeline ─▶ animation overlay ─▶ effective project ────────────┼─▶ ImageRenderer ─▶ canvas
 *  pointers / camera rig / adaptive quality ──────────────────────┘
 */
import { applyOverlay } from "../animation/applyOverlay";
import { AnimationMixer } from "../animation/AnimationMixer";
import { PlaybackController } from "../animation/Timeline";
import type { EasingName } from "../animation/easing";
import { CameraRig } from "../camera/CameraRig";
import type { CameraTool } from "../camera/CameraRig";
import type { ParticleBuffer } from "../core/ParticleBuffer";
import { emitterSourceKey } from "../core/emitter";
import { samplingDependencies } from "../core/types";
import type { CameraConfig, ImageAsset, ImageProject, Layer } from "../core/types";
import { buildEmitterPool } from "../image/EmitterSources";
import { assetKey as defaultAssetKey, decodeAsset } from "../image/ImageLoader";
import type { RGBAImage } from "../image/ImageAnalyzer";
import { PointerInteraction } from "../interaction/PointerInteraction";
import { ImageRenderer } from "../rendering/ImageRenderer";
import { AdaptiveQuality, capFraction } from "../rendering/quality";
import { MainThreadSampler } from "../workers/SamplerBackend";
import type { SamplerBackend } from "../workers/SamplerBackend";
import type { ChainJob } from "../workers/samplerCore";

export type LayerState = "idle" | "sampling" | "ready" | "error";

export interface RuntimeStats {
  fps: number;
  frameMs: number;
  /** Particles drawn this frame (after level of detail). */
  particles: number;
  /** Particles in all visible layers before level of detail. */
  totalParticles: number;
  fraction: number;
  passes: number;
  /** Seconds the last sampling job took. */
  sampleMs: number;
}

export interface RuntimeOptions {
  sampler?: SamplerBackend;
  preserveDrawingBuffer?: boolean;
  decode?: (asset: ImageAsset, resolution: number, which: "color" | "depth") => Promise<RGBAImage>;
  /** Milliseconds a changed sampling setting waits before re-sampling (slider drags). */
  debounceMs?: number;
}

interface Chain { key: string; buffers: ParticleBuffer[] }

export class StudioRuntime {
  readonly renderer: ImageRenderer;
  readonly rig = new CameraRig();
  readonly pointers = new PointerInteraction();
  readonly mixer = new AnimationMixer();
  readonly quality = new AdaptiveQuality();
  playback: PlaybackController;
  project: ImageProject;
  tool: CameraTool = "interact";
  stats: RuntimeStats = { fps: 0, frameMs: 0, particles: 0, totalParticles: 0, fraction: 1, passes: 0, sampleMs: 0 };
  /** Fired when a layer's sampling state changes. */
  onLayerState: ((id: string, state: LayerState, message?: string) => void) | null = null;
  /** Fired when a gesture or tween wants to write a value back into the project. */
  onCommitCamera: ((camera: CameraConfig) => void) | null = null;
  onCommitValue: ((path: string, value: number) => void) | null = null;
  readonly layerStates = new Map<string, LayerState>();

  private readonly sampler: SamplerBackend;
  private readonly decode: NonNullable<RuntimeOptions["decode"]>;
  private readonly debounceMs: number;
  private chains = new Map<string, Chain>();
  private wanted = new Map<string, string>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private emitTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Settings that produced no launch points (an area with nothing in it), so they are not rebuilt on every edit. */
  private emptyPools = new Map<string, string>();
  private generation = new Map<string, number>();
  private pendingLayers = new Set<string>();
  private raf = 0;
  private last = 0;
  private fpsEma = 60;
  private detach: (() => void)[] = [];
  private readyWaiters: (() => void)[] = [];
  private loaded = false;
  private disposed = false;
  /** Shader clock (seconds). Runs continuously so micro-motion stays alive while the timeline is paused. */
  clock = 0;
  frozen = false;

  constructor(readonly canvas: HTMLCanvasElement, project: ImageProject, options: RuntimeOptions = {}) {
    this.renderer = new ImageRenderer(canvas, { preserveDrawingBuffer: options.preserveDrawingBuffer });
    this.sampler = options.sampler ?? new MainThreadSampler();
    this.decode = options.decode ?? ((a, r, w) => decodeAsset(a, r, w));
    this.debounceMs = options.debounceMs ?? 0;
    this.project = project;
    this.playback = new PlaybackController(project.timeline);
    this.rig.onCommit = (c) => this.onCommitCamera?.(c);
    this.mixer.onTweenDone = (path, value) => this.onCommitValue?.(path, value);
    this.pointers.onTrigger = (e) => this.playback.fire(e);
    this.rig.reset(project.camera);
    this.reconcile(true);
  }

  /* ───────────────────────────── project ───────────────────────────── */

  setProject(project: ImageProject): void {
    const modeChanged = project.mode !== this.project.mode;
    this.project = project;
    this.playback.setTimeline(project.timeline);
    if (modeChanged) this.rig.reset(project.camera);
    this.reconcile(false);
  }

  private samplingKey(layer: Layer): string {
    const assets = this.project.assets;
    return samplingDependencies(layer, (id) => defaultAssetKey(assets.find((a) => a.id === id))) + `|${layer.morph.mapping}`;
  }

  private reconcile(immediate: boolean): void {
    const live = new Set(this.project.layers.map((l) => l.id));
    for (const id of [...this.chains.keys(), ...this.wanted.keys()]) {
      if (!live.has(id)) this.dropLayer(id);
    }
    for (const layer of this.project.layers) {
      if (layer.assets.length === 0) { if (this.renderer.hasLayer(layer.id)) this.dropLayer(layer.id); continue; }
      const key = this.samplingKey(layer);
      if (this.wanted.get(layer.id) === key) continue;
      this.wanted.set(layer.id, key);
      const old = this.timers.get(layer.id);
      if (old) clearTimeout(old);
      const delay = immediate || !this.chains.has(layer.id) ? 0 : this.debounceMs;
      this.setState(layer.id, "sampling");
      this.pendingLayers.add(layer.id);
      if (delay <= 0) void this.sampleLayer(layer.id, key);
      else this.timers.set(layer.id, setTimeout(() => void this.sampleLayer(layer.id, key), delay));
    }
    for (const layer of this.project.layers) this.syncEmitter(layer.id);
    if (!this.loaded) {
      this.loaded = true;
      if (this.project.timeline.autoplay) this.playback.play();
      this.playback.fire("load");
    }
  }

  private dropLayer(id: string): void {
    this.sampler.cancel(id);
    this.chains.delete(id);
    this.wanted.delete(id);
    this.pendingLayers.delete(id);
    this.layerStates.delete(id);
    const t = this.timers.get(id);
    if (t) clearTimeout(t);
    this.timers.delete(id);
    const et = this.emitTimers.get(id);
    if (et) clearTimeout(et);
    this.emitTimers.delete(id);
    this.emptyPools.delete(id);
    this.renderer.removeLayer(id);
    this.checkReady();
  }

  private setState(id: string, state: LayerState, message?: string): void {
    this.layerStates.set(id, state);
    this.onLayerState?.(id, state, message);
  }

  private async sampleLayer(id: string, key: string): Promise<void> {
    const layer = this.project.layers.find((l) => l.id === id);
    if (!layer || this.disposed) return;
    const gen = (this.generation.get(id) ?? 0) + 1;
    this.generation.set(id, gen);
    try {
      const images: ChainJob["images"] = [];
      for (const aid of layer.assets) {
        const asset = this.project.assets.find((a) => a.id === aid);
        if (!asset) continue;
        const image = await this.decode(asset, layer.sampling.resolution, "color");
        const depthImage = asset.depthUrl ? await this.decode(asset, layer.sampling.resolution, "depth") : null;
        images.push({ image, depthImage });
      }
      if (!images.length) throw new Error("This layer has no usable image");
      if (this.wanted.get(id) !== key || this.generation.get(id) !== gen) return;
      const result = await this.sampler.run(id, { images, sampling: layer.sampling, depth: layer.depth, mapping: layer.morph.mapping });
      if (!result || this.disposed || this.wanted.get(id) !== key || this.generation.get(id) !== gen) return;
      this.chains.set(id, { key, buffers: result.buffers });
      this.stats.sampleMs = result.ms;
      const current = this.project.layers.find((l) => l.id === id) ?? layer;
      const slot = this.slotFor(current, result.buffers.length);
      this.renderer.setLayer({ id, a: result.buffers[slot], b: result.buffers[slot + 1] ?? null, slotBase: slot });
      this.syncEmitter(id, true);
      this.pendingLayers.delete(id);
      this.setState(id, "ready");
      this.checkReady();
    } catch (error) {
      this.pendingLayers.delete(id);
      this.setState(id, "error", error instanceof Error ? error.message : String(error));
      this.checkReady();
    }
  }

  /**
   * Keeps the GPU launch-point pool of a layer's emitter in step with its settings. The pool only depends on the source image
   * buffer and on a handful of "which particles launch" settings (see emitterSourceKey); every other emitter control is a
   * shader uniform and costs nothing here. Rebuilds are debounced while a slider is dragged and the pool is freed when the
   * emitter is switched off.
   */
  private syncEmitter(id: string, immediate = false): void {
    const layer = this.project.layers.find((l) => l.id === id);
    const chain = this.chains.get(id);
    const pending = this.emitTimers.get(id);
    if (!layer || !layer.emitter.enabled || !chain) {
      if (pending) { clearTimeout(pending); this.emitTimers.delete(id); }
      this.emptyPools.delete(id);
      if (this.renderer.emitterKey(id) !== undefined) this.renderer.setEmitterPool(id, null, "");
      return;
    }
    const key = this.emitterKeyOf(layer, chain);
    if ((this.renderer.emitterKey(id) === key || this.emptyPools.get(id) === key) && !pending) return;
    if (pending) clearTimeout(pending);
    const run = () => {
      this.emitTimers.delete(id);
      const cur = this.project.layers.find((l) => l.id === id);
      const ch = this.chains.get(id);
      if (!cur || !ch || this.disposed || !cur.emitter.enabled) return;
      const k = this.emitterKeyOf(cur, ch);
      if (this.renderer.emitterKey(id) === k) return;
      const slot = this.renderer.layerSlot(id) ?? this.slotFor(cur, ch.buffers.length);
      const buffer = ch.buffers[Math.min(slot, ch.buffers.length - 1)];
      const pool = buffer ? buildEmitterPool(buffer, cur.emitter, cur.sampling.seed) : null;
      this.renderer.setEmitterPool(id, pool, k);
      if (pool) this.emptyPools.delete(id); else this.emptyPools.set(id, k);
    };
    if (immediate || this.debounceMs <= 0 || this.renderer.emitterKey(id) === undefined) run();
    else this.emitTimers.set(id, setTimeout(run, this.debounceMs));
  }

  private emitterKeyOf(layer: Layer, chain: Chain): string {
    const slot = this.renderer.layerSlot(layer.id) ?? this.slotFor(layer, chain.buffers.length);
    return `${chain.key}#${slot}#${layer.sampling.seed}#${emitterSourceKey(layer.emitter)}`;
  }

  private slotFor(layer: Layer, length: number): number {
    if (length < 2) return 0;
    return Math.max(0, Math.min(length - 2, Math.floor(layer.morph.position)));
  }

  private checkReady(): void {
    if (this.pendingLayers.size > 0) return;
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    for (const w of waiters) w();
  }

  /** Resolves when every layer has been sampled and uploaded. */
  whenReady(): Promise<void> {
    if (this.pendingLayers.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.readyWaiters.push(resolve));
  }

  get totalParticles(): number {
    let n = 0;
    for (const l of this.project.layers) if (l.visible) n += this.renderer.layerCount(l.id);
    return n;
  }

  /* ───────────────────────────── frame ───────────────────────────── */

  /** Advances time by `dt` and draws one frame. Deterministic for a fixed `dt` (used by video export). */
  advance(dt: number, options: { transparent?: boolean; fraction?: number } = {}): void {
    if (this.disposed || this.renderer.isLost) return;
    if (!this.frozen) this.clock += dt;
    this.playback.advance(dt);
    const overlay = this.mixer.evaluate(this.project, this.playback, dt);
    const eff = applyOverlay(this.project, overlay);
    let cameraAnimated = false;
    for (const key of overlay.values.keys()) if (key.startsWith("camera.")) { cameraAnimated = true; break; }
    this.rig.sync(eff.camera, eff.mode, cameraAnimated);
    this.rig.cam.update(dt);
    if (eff.mode === "2d") { this.rig.cam.yaw = 0; this.rig.cam.pitch = 0; }
    this.pointers.update(dt);

    // Morph chains: swap the aligned pair when the morph position crosses into the next image.
    for (const layer of eff.layers) {
      const chain = this.chains.get(layer.id);
      if (!chain || chain.buffers.length < 2) continue;
      const slot = this.slotFor(layer, chain.buffers.length);
      if (this.renderer.layerSlot(layer.id) !== slot) {
        this.renderer.setMorphPair(layer.id, chain.buffers[slot], chain.buffers[slot + 1], slot);
        this.syncEmitter(layer.id);
      }
    }

    const total = this.totalParticles;
    this.stats.totalParticles = total;
    const cap = capFraction(total, eff.render.particleCap);
    const fraction = options.fraction ?? Math.min(cap, this.quality.fraction);
    const stats = this.renderer.render({
      project: eff, time: this.clock, dt, camera: this.rig.cam, pointers: this.pointers.snapshot, fraction, transparent: options.transparent,
    });
    this.stats.particles = stats.particles;
    this.stats.passes = stats.passes;
    this.stats.fraction = fraction;
  }

  /** Starts the real-time loop. */
  start(): void {
    if (this.raf || this.disposed) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const frameMs = Math.min(250, now - this.last);
      this.last = now;
      if (frameMs <= 0) return;
      this.fpsEma += (1000 / frameMs - this.fpsEma) * 0.08;
      this.stats.fps = this.fpsEma;
      this.stats.frameMs = frameMs;
      this.quality.update(frameMs, this.project.render.targetFps, this.project.render.adaptive);
      this.advance(frameMs / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }
  get running(): boolean { return this.raf !== 0; }

  /** Cancels simulation drift: every particle jumps to where the current formation wants it. */
  bake(): void { this.renderer.resetSimulation(); }

  /** Starts the animation clock over: the image is clean again and the emission builds up from nothing. */
  restart(): void {
    this.clock = 0;
    this.playback.seek(0);
    this.renderer.resetSimulation();
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.renderer.resize(cssW, cssH, dpr);
    this.quality.reset();
  }

  /** Renders the current state and returns un-premultiplied pixels (stills, thumbnails). */
  capture(options: { transparent?: boolean } = {}): { width: number; height: number; data: Uint8ClampedArray } {
    const eff = applyOverlay(this.project, this.mixer.overlay);
    return this.renderer.capture({ project: eff, time: this.clock, dt: 0, camera: this.rig.cam, pointers: this.pointers.snapshot, fraction: 1, transparent: options.transparent });
  }

  /* ───────────────────────────── input & transitions ───────────────────────────── */

  attachInput(el: HTMLElement): void {
    this.detach.push(this.pointers.attach(el, () => this.rig.cam, () => this.project.interaction));
    this.detach.push(this.rig.attach(el, () => this.tool, () => this.project.camera));
  }

  /** Drives every visible layer's formation progress to `to` (Assemble = 1, Disassemble = 0). */
  formTo(to: number, duration: number, easing: EasingName = "inOutCubic"): void {
    for (const layer of this.project.layers) {
      if (!layer.visible) continue;
      const path = `layer.${layer.id}.formation.progress`;
      const from = this.mixer.overlay.get(path, layer.formation.progress);
      this.mixer.tween(path, from, to, duration, easing);
    }
  }

  /** Smoothly changes a layer's morph position (image → image / shape / text). */
  morphTo(layerId: string, to: number, duration: number, easing: EasingName = "inOutCubic"): void {
    const layer = this.project.layers.find((l) => l.id === layerId);
    if (!layer) return;
    const path = `layer.${layerId}.morph.position`;
    this.mixer.tween(path, this.mixer.overlay.get(path, layer.morph.position), to, duration, easing);
  }

  dispose(): void {
    this.disposed = true;
    this.stop();
    for (const t of this.timers.values()) clearTimeout(t);
    for (const t of this.emitTimers.values()) clearTimeout(t);
    for (const d of this.detach) d();
    this.detach = [];
    this.sampler.dispose();
    this.renderer.dispose();
    for (const w of this.readyWaiters) w();
    this.readyWaiters = [];
  }
}
