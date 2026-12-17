/**
 * Owns the studio's simulation / camera / render loop and the rendering backend.
 *
 * It replaces the single "engine lifecycle" effect that used to live in Studio3D.tsx and splits it in two:
 *   1. the SIMULATION and LOOP effect runs once. The simulation, camera and project state live here for the whole
 *      session, so nothing is lost when the backend changes;
 *   2. the BACKEND effect re-runs when the engine changes. A canvas can only ever hold one context type, so the
 *      component remounts its <canvas> (key = engine) and this effect builds the matching renderer on the new one.
 *
 * Quality: in Auto mode an AdaptiveQuality controller moves one tier at a time; Performance and Quality pin a tier.
 * The particle count is never changed to chase frame rate.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type { LayerLook } from "../renderer";
import { GLRenderer, type Renderer, type RenderInput } from "../renderer";
import type { Layer, Project3D } from "../types";
import { QUALITY } from "../types";
import { OrbitCamera } from "../camera";
import { Simulation } from "../simulation";
import { PointerController } from "../interaction";
import { buildFormation } from "../generators/index";
import { makeLayer } from "../project";
import { CanvasParticleRenderer } from "./canvasRenderer";
import { normalizeRenderSettings, type CanvasEngineSettings, type RenderEngine } from "./settings";
import { AdaptiveQuality } from "./perfMonitor";
import { autoStartTier, resolveQuality, simProfile, tierLabel, MAX_TIER, PERFORMANCE_TIER, type RenderQuality } from "./quality";

export interface StudioStats {
  fps: number; sim: number; gpu: number; n: number; backend: string; gpuName: string; hdr: boolean;
  /** Kept for older readers of the stats object; adaptation never removes particles any more, so this stays 1. */
  active: number;
  tier: number; tierLabel: string; engineLabel: string; resolution: string; gpuTimer: number; idle: boolean;
}
export const INITIAL_STATS: StudioStats = { fps: 0, sim: 0, gpu: 0, n: 0, backend: "", gpuName: "", hdr: false, active: 1, tier: MAX_TIER, tierLabel: "", engineLabel: "", resolution: "", gpuTimer: 0, idle: false };

export interface PlayState { playing: boolean; idx: number; t: number; dir: number }
export interface RenderEngineArgs {
  project: Project3D;
  canvasRef: RefObject<HTMLCanvasElement>; hostRef: RefObject<HTMLDivElement>;
  simRef: MutableRefObject<Simulation | null>; camRef: MutableRefObject<OrbitCamera | null>; rendRef: MutableRefObject<Renderer | null>;
  projRef: MutableRefObject<Project3D>; activeRef: MutableRefObject<boolean>; playRef: MutableRefObject<PlayState>;
  setStats: (s: StudioStats) => void; setPlaying: (v: boolean) => void; setNotice: (v: string) => void;
}
export interface RenderEngineState {
  /** The engine actually running (differs from the request when WebGL2 is unavailable or failed). */
  engine: RenderEngine; requested: RenderEngine; webglSupported: boolean; fallbackReason: string;
}

type Tunable = Renderer & { applyQuality?: (q: RenderQuality) => void; setSettings?: (s: CanvasEngineSettings) => void; gpuMs?: number };

export function useRenderEngine(a: RenderEngineArgs): RenderEngineState {
  const { project, canvasRef, hostRef, simRef, camRef, rendRef, projRef, activeRef, playRef, setStats, setPlaying, setNotice } = a;
  const settings = useMemo(() => normalizeRenderSettings(project.render), [project.render]);
  const webglSupported = useMemo(() => GLRenderer.supported(), []);
  const [failed, setFailed] = useState("");
  const requested = settings.engine;
  const engine: RenderEngine = requested === "webgl" && webglSupported && !failed ? "webgl" : "canvas";
  const fallbackReason = requested === "webgl" && engine === "canvas" ? (failed || "WebGL2 is not available on this device") : "";

  const engineRef = useRef<RenderEngine>(engine); engineRef.current = engine;
  const tierRef = useRef(MAX_TIER);
  const qualityRef = useRef<RenderQuality>(resolveQuality({ engine, settings, tier: MAX_TIER, base: QUALITY[project.quality] }));
  const perfRef = useRef<AdaptiveQuality>(new AdaptiveQuality(5));

  /** Resolves the quality for the current mode / tier and hands it to the renderer and the simulation. */
  const pushQuality = useCallback(() => {
    const p = projRef.current, rs = normalizeRenderSettings(p.render), base = QUALITY[p.quality];
    const rq = resolveQuality({ engine: engineRef.current, settings: rs, tier: tierRef.current, base });
    qualityRef.current = rq;
    const r = rendRef.current as Tunable | null;
    if (r) { if (engineRef.current === "canvas") r.setSettings?.(rs.canvas); r.applyQuality?.(rq); }
    simRef.current?.configure(p.sim, p.behaviors, p.deformers, simProfile(rq, base));
  }, [projRef, rendRef, simRef]);
  const pushRef = useRef(pushQuality); pushRef.current = pushQuality;

  /* 1 ─ simulation, camera and the render loop (once) */
  useEffect(() => {
    const host = hostRef.current!;
    const sim = new Simulation(), cam = new OrbitCamera();
    simRef.current = sim; camRef.current = cam; cam.apply(projRef.current.camera);
    let raf = 0, last = performance.now(), acc = 0, frames = 0, statT = performance.now(), visible = true, wasPaused = true;
    const io = new IntersectionObserver((e) => { visible = e[0]?.isIntersecting ?? true; }); io.observe(host);
    let layerSrc: Layer[] | null = null, layerLook: LayerLook[] = [];
    const input = {} as RenderInput;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!activeRef.current || document.hidden || !visible) { last = now; wasPaused = true; return; }
      const frameMs = now - last, dt = Math.min(0.1, frameMs / 1000); last = now;
      if (wasPaused) { perfRef.current.reset(undefined, now); wasPaused = false; }
      const p = projRef.current, pr = playRef.current;
      if (pr.playing && !sim.morphing && p.timeline.steps.length) {
        pr.t += dt;
        const step = p.timeline.steps[pr.idx % p.timeline.steps.length];
        if (pr.t >= step.hold) {
          pr.t = 0;
          let next = pr.idx + pr.dir;
          if (p.timeline.mode === "pingpong") { if (next >= p.timeline.steps.length || next < 0) { pr.dir = -pr.dir; next = pr.idx + pr.dir; } }
          else if (next >= p.timeline.steps.length) { if (p.timeline.mode === "once") { pr.playing = false; setPlaying(false); next = pr.idx; } else next = 0; }
          if (next !== pr.idx || !pr.playing) {
            pr.idx = Math.max(0, Math.min(p.timeline.steps.length - 1, next));
            const g = p.timeline.steps[pr.idx].generator, f = buildFormation([makeLayer(g)], Math.min(p.count, QUALITY[p.quality].maxCount), 1);
            sim.morphTo(f, { duration: p.timeline.morph, easing: p.timeline.easing });
          }
        }
      }
      const t0 = performance.now();
      sim.update(dt); cam.update(dt);
      const simMs = performance.now() - t0;
      const renderer = rendRef.current as Tunable | null;
      if (renderer) {
        if (layerSrc !== p.layers) { layerSrc = p.layers; layerLook = p.layers.map((l) => ({ palette: l.palette, sizeMul: l.sizeMul, opacityMul: l.opacityMul })); }
        input.n = sim.active; input.pos = sim.pos; input.vel = sim.vel; input.nrm = sim.nrm; input.t = sim.t; input.size = sim.size; input.alpha = sim.alpha; input.phase = sim.phase; input.layer = sim.layer;
        input.attrVersion = sim.attrVersion; input.simVersion = sim.simVersion; input.time = sim.time; input.camera = cam; input.look = p.look; input.layers = layerLook; input.beams = p.beams;
        input.bloomLevel = qualityRef.current.bloomLevel; input.focus = cam.distance; input.range = Math.max(0.5, sim.radius);
        renderer.render(input);
        frames++; acc += dt;
        if (projRef.current.render?.mode === "auto" || projRef.current.render === undefined) {
          const next = perfRef.current.frame(frameMs, now, renderer.gpuMs ?? 0);
          if (next !== null) { tierRef.current = next; pushRef.current(); }
        }
        if (now - statT > 600) {
          const rq = qualityRef.current, mode = projRef.current.render?.mode ?? "auto", cv = canvasRef.current;
          setStats({
            fps: Math.round(frames / Math.max(0.001, acc)), sim: Math.round(simMs * 10) / 10, gpu: Math.round(renderer.renderMs * 10) / 10, n: sim.active, backend: renderer.info.kind, gpuName: renderer.info.gpu, hdr: renderer.info.hdr, active: 1,
            tier: rq.tier, tierLabel: mode === "auto" ? `auto · ${tierLabel(rq.tier).toLowerCase()}` : mode, engineLabel: engineRef.current === "webgl" ? "WebGL" : "2D Canvas", resolution: cv ? `${cv.width}×${cv.height}` : "",
            gpuTimer: Math.round((renderer.gpuMs ?? 0) * 10) / 10, idle: sim.idle,
          });
          frames = 0; acc = 0; statT = now;
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); io.disconnect(); simRef.current = null; camRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 2 ─ the rendering backend: rebuilt on the freshly mounted <canvas> whenever the engine changes */
  useEffect(() => {
    const canvas = canvasRef.current, host = hostRef.current, cam = camRef.current, sim = simRef.current;
    if (!canvas || !host || !cam || !sim) return;
    let renderer: Renderer;
    try { renderer = engine === "webgl" ? new GLRenderer(canvas) : new CanvasParticleRenderer(canvas); }
    catch (error) { if (engine === "webgl") setFailed(`WebGL2 failed to start: ${error instanceof Error ? error.message : String(error)}`); return; }
    rendRef.current = renderer; engineRef.current = engine;
    const ptr = new PointerController(canvas, cam, sim, () => projRef.current.interaction);
    const fit = () => { const r = host.getBoundingClientRect(); renderer.resize(r.width, r.height, window.devicePixelRatio || 1); };
    const ro = new ResizeObserver(fit); ro.observe(host);
    const rs = normalizeRenderSettings(projRef.current.render);
    const start = autoStartTier({ cores: navigator.hardwareConcurrency, dpr: window.devicePixelRatio, coarsePointer: matchMedia?.("(pointer: coarse)").matches, particles: projRef.current.count, engine });
    perfRef.current.reset(start, performance.now()); tierRef.current = rs.mode === "auto" ? start : tierRef.current;
    pushRef.current(); fit();
    return () => {
      ro.disconnect(); ptr.dispose(); renderer.dispose(); if (rendRef.current === renderer) rendRef.current = null;
      // The old <canvas> is already detached when the engine was switched: free its GPU context now instead of waiting for GC.
      // (A canvas that is still in the DOM is left alone: React StrictMode re-runs this effect on the same element.)
      if (!canvas.isConnected) { try { canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { /* not a WebGL canvas */ } }
    };
  }, [engine, canvasRef, hostRef, camRef, simRef, rendRef, projRef]);

  /* 3 ─ any change to mode, overrides, project quality or the simulation settings re-resolves the quality */
  useEffect(() => {
    if (settings.mode !== "auto") tierRef.current = settings.mode === "quality" ? MAX_TIER : PERFORMANCE_TIER;
    pushQuality();
  }, [settings.mode, project.render, project.quality, project.sim, project.behaviors, project.deformers, pushQuality]);
  useEffect(() => { if (settings.mode === "auto") perfRef.current.reset(tierRef.current, performance.now()); }, [settings.mode, engine]);

  useEffect(() => { if (fallbackReason) setNotice(`${fallbackReason}. Using the 2D Canvas engine; your WebGL settings are kept.`); }, [fallbackReason, setNotice]);

  return { engine, requested, webglSupported, fallbackReason };
}
