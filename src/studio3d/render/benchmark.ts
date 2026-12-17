/**
 * In-studio benchmark: renders equivalent particle formations with each engine on off-screen canvases and reports
 * measured numbers. Nothing here is a claim: every figure comes from this device when you press Run.
 *
 * "webgl-legacy" runs the WebGL renderer with its optimisations switched off (the original upload / palette /
 * allocation behaviour), so the old and new WebGL paths are compared in the same build on the same machine.
 */
import type { Project3D } from "../types";
import { QUALITY } from "../types";
import { OrbitCamera } from "../camera";
import { GLRenderer, type Renderer, type RenderInput } from "../renderer";
import { buildFormation } from "../generators/index";
import { makeLayer } from "../project";
import { CanvasParticleRenderer } from "./canvasRenderer";
import { defaultRenderSettings } from "./settings";
import { resolveQuality } from "./quality";

export type BenchEngine = "canvas" | "webgl" | "webgl-legacy";
export type BenchScenario = "idle" | "interactive";
export interface BenchRow {
  engine: BenchEngine; scenario: BenchScenario; count: number; dpr: number;
  initMs: number; meanMs: number; p95Ms: number; stdMs: number; fps: number; heapMB: number | null; ok: boolean; note?: string;
}
export interface BenchOptions {
  counts: number[]; dprs: number[]; engines: BenchEngine[]; scenarios: BenchScenario[];
  frames: number; warmup: number; width: number; height: number;
  onProgress?: (done: number, total: number, label: string) => void;
  cancelled?: () => boolean;
}
export const DEFAULT_BENCH: BenchOptions = { counts: [100, 250, 500, 1000, 5000, 20000], dprs: [1], engines: ["canvas", "webgl", "webgl-legacy"], scenarios: ["idle", "interactive"], frames: 60, warmup: 15, width: 960, height: 540 };

const heap = () => { const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory; return m ? m.usedJSHeapSize / 1048576 : null; };
const pause = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));

function sync(engine: BenchEngine, canvas: HTMLCanvasElement) {
  if (engine === "canvas") { canvas.getContext("2d")?.getImageData(0, 0, 1, 1); return; }
  const gl = canvas.getContext("webgl2"); if (gl) { const px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
}

export async function runBenchmark(project: Project3D, opt: BenchOptions): Promise<BenchRow[]> {
  const rows: BenchRow[] = [], total = opt.counts.length * opt.dprs.length * opt.engines.length * opt.scenarios.length;
  const base = QUALITY[project.quality], glOk = GLRenderer.supported();
  let done = 0;
  for (const count of opt.counts) {
    const f = buildFormation([makeLayer("sphere")], count, 1);
    for (const dpr of opt.dprs) for (const engine of opt.engines) for (const scenario of opt.scenarios) {
      if (opt.cancelled?.()) return rows;
      opt.onProgress?.(done, total, `${engine} · ${count.toLocaleString()} · ${scenario} · ${dpr}×`);
      const row: BenchRow = { engine, scenario, count, dpr, initMs: 0, meanMs: 0, p95Ms: 0, stdMs: 0, fps: 0, heapMB: null, ok: false };
      if (engine !== "canvas" && !glOk) { row.note = "WebGL2 unavailable"; rows.push(row); done++; continue; }
      const canvas = document.createElement("canvas");
      let renderer: Renderer | null = null;
      try {
        const h0 = heap(), t0 = performance.now();
        renderer = engine === "canvas" ? new CanvasParticleRenderer(canvas) : new GLRenderer(canvas);
        if (engine === "webgl-legacy") (renderer as unknown as { optimizations: boolean }).optimizations = false;
        const eng = engine === "canvas" ? "canvas" : "webgl", rs = { ...defaultRenderSettings(), mode: "quality" as const };
        (renderer as unknown as { applyQuality?: (q: unknown) => void }).applyQuality?.(resolveQuality({ engine: eng, settings: rs, tier: 6, base }));
        renderer.resize(opt.width, opt.height, dpr);
        const cam = new OrbitCamera(); cam.apply(project.camera); cam.frame(Math.max(0.6, f.radius), 1.25); cam.autoRotate = 0;
        const n = f.n, pos = new Float32Array(f.pos), vel = new Float32Array(n * 3);
        const input: RenderInput = { n, pos, vel, nrm: f.nrm, t: f.t, size: f.size, alpha: f.alpha, phase: f.phase, layer: f.layer, attrVersion: 1, simVersion: 1, time: 0, camera: cam, look: project.look, layers: [{ palette: null, sizeMul: 1, opacityMul: 1 }], beams: [], bloomLevel: base.bloom, focus: cam.distance, range: Math.max(0.5, f.radius) };
        const frame = (i: number) => {
          cam.yaw += 0.02; input.time = i / 60;
          if (scenario === "interactive") { for (let k = 0; k < n * 3; k += 3) pos[k] += Math.sin(i * 0.1 + k) * 1e-4; input.simVersion = (input.simVersion ?? 0) + 1; }
          renderer!.render(input); sync(engine, canvas);
        };
        frame(0); row.initMs = performance.now() - t0;
        for (let i = 1; i <= opt.warmup; i++) frame(i);
        const times = new Float64Array(opt.frames);
        for (let i = 0; i < opt.frames; i++) { const a = performance.now(); frame(opt.warmup + 1 + i); times[i] = performance.now() - a; }
        const sorted = Array.from(times).sort((x, y) => x - y), mean = times.reduce((s, v) => s + v, 0) / times.length;
        row.meanMs = mean; row.p95Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
        row.stdMs = Math.sqrt(times.reduce((s, v) => s + (v - mean) * (v - mean), 0) / times.length); row.fps = 1000 / Math.max(0.001, mean);
        const h1 = heap(); row.heapMB = h0 !== null && h1 !== null ? Math.round((h1 - h0) * 10) / 10 : null; row.ok = true;
      } catch (error) { row.note = error instanceof Error ? error.message : String(error); }
      finally { try { renderer?.dispose(); } catch { /* ignore */ } }
      rows.push(row); done++;
      await pause();
    }
  }
  opt.onProgress?.(total, total, "done");
  return rows;
}
