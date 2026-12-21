/**
 * Image → particles. Orchestrates analysis, depth, density and placement and fills a ParticleBuffer.
 * Deterministic: the same pixels, settings and seed always give the same particles in the same order.
 */
import { Rng } from "../../studio3d/math";
import { acquireBuffer } from "../core/ParticleBuffer";
import type { ParticleBuffer } from "../core/ParticleBuffer";
import type { DepthConfig, SamplingConfig } from "../core/types";
import { analyzeImage } from "./ImageAnalyzer";
import type { AnalysisMaps, RGBAImage } from "./ImageAnalyzer";
import { depthGradient, estimateDepth } from "./DepthEstimator";
import { buildDensity, placePoints } from "./SamplingAlgorithms";

export interface SampleInput {
  image: RGBAImage;
  /** Optional imported depth map, already decoded. */
  importedDepth?: RGBAImage | null;
  sampling: SamplingConfig;
  depth: DepthConfig;
}

export interface SampleResult {
  buffer: ParticleBuffer;
  maps: AnalysisMaps;
  /** Milliseconds spent per stage (for the stats overlay and tests). */
  timings: Record<string, number>;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Bilinear lookup of one channel of a w×h map at float pixel coordinates (pixel centres at +0.5). */
function bilinear(map: Float32Array, w: number, h: number, x: number, y: number): number {
  const fx = Math.min(w - 1, Math.max(0, x - 0.5)), fy = Math.min(h - 1, Math.max(0, y - 0.5));
  const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
  return (map[y0 * w + x0] * (1 - tx) + map[y0 * w + x1] * tx) * (1 - ty) + (map[y1 * w + x0] * (1 - tx) + map[y1 * w + x1] * tx) * ty;
}

export async function sampleImage(input: SampleInput, options: { yieldBetweenStages?: boolean } = {}): Promise<SampleResult> {
  const { image, sampling: cfg, depth: depthCfg } = input;
  const { width: w, height: h } = image;
  const timings: Record<string, number> = {};
  const stage = async (name: string, started: number) => {
    timings[name] = now() - started;
    if (options.yieldBetweenStages) await tick();
  };

  let t = now();
  const maps = analyzeImage(image, cfg);
  await stage("analyze", t);

  t = now();
  const depthResult = await estimateDepth(image, maps, depthCfg, cfg.seed, input.importedDepth);
  const grad = depthGradient(depthResult.depth, w, h);
  await stage("depth", t);

  t = now();
  const field = buildDensity(maps, cfg);
  await stage("density", t);

  t = now();
  const count = Math.max(1, Math.round(cfg.count));
  const { points } = placePoints(field, count, cfg);
  await stage("place", t);

  t = now();
  const buffer = acquireBuffer(count);
  buffer.count = count;
  buffer.aspect = w / h;
  const rng = new Rng((cfg.seed * 2654435761 + 12345) >>> 0);
  const aspect = w / h;
  const edgeWidth = Math.max(2, 0.05 * Math.max(w, h));
  const pres = clamp01(cfg.colorPreservation);
  const { data } = image;
  const minSize = Math.min(cfg.minSize, cfg.maxSize), maxSize = Math.max(cfg.minSize, cfg.maxSize);
  const meanWeight = Math.max(1e-6, field.mean);
  const rgb = new Float32Array(4);

  for (let i = 0; i < count; i++) {
    const px = points.px[i], py = points.py[i];
    const u = px / w, v = py / h;
    buffer.u[i] = u; buffer.v[i] = v;
    buffer.x[i] = (u - 0.5) * 2 * aspect;
    buffer.y[i] = 1 - v * 2;

    // Colour: bilinear RGBA, then blend towards pure luminance when colour preservation < 1.
    const fx = Math.min(w - 1, Math.max(0, px - 0.5)), fy = Math.min(h - 1, Math.max(0, py - 0.5));
    const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    const o00 = (y0 * w + x0) * 4, o10 = (y0 * w + x1) * 4, o01 = (y1 * w + x0) * 4, o11 = (y1 * w + x1) * 4;
    for (let c = 0; c < 4; c++) rgb[c] = data[o00 + c] * w00 + data[o10 + c] * w10 + data[o01 + c] * w01 + data[o11 + c] * w11;
    const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    const k = i * 4;
    buffer.color[k] = Math.round(lum + (rgb[0] - lum) * pres);
    buffer.color[k + 1] = Math.round(lum + (rgb[1] - lum) * pres);
    buffer.color[k + 2] = Math.round(lum + (rgb[2] - lum) * pres);
    buffer.color[k + 3] = Math.round(rgb[3] * clamp01(0.35 + 0.65 * bilinear(maps.subject, w, h, px, py)));

    buffer.depth[i] = bilinear(depthResult.depth, w, h, px, py);
    buffer.nx[i] = bilinear(grad.gx, w, h, px, py);
    buffer.ny[i] = bilinear(grad.gy, w, h, px, py);
    buffer.luma[i] = clamp01(lum / 255);
    const pix = Math.min(h - 1, py | 0) * w + Math.min(w - 1, px | 0);
    buffer.group[i] = maps.region[pix];
    buffer.edge[i] = 1 - smoothstep(0, edgeWidth, maps.dist[pix]);

    const rel = field.smooth[pix] / meanWeight;
    const r0 = rng.next(), r1 = rng.next(), r2 = rng.next();
    buffer.rand[i * 3] = r0; buffer.rand[i * 3 + 1] = r1; buffer.rand[i * 3 + 2] = r2;
    // Dense regions get smaller particles so detail stays crisp; sparse regions get larger, softer ones.
    buffer.size[i] = (maxSize + (minSize - maxSize) * smoothstep(0.35, 2.4, rel)) * (0.85 + 0.3 * r1);
  }
  await stage("fill", t);
  return { buffer, maps, timings };
}
