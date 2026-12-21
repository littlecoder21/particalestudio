/**
 * Depth generation. A single photograph does not contain real 3D geometry, so every method here builds a plausible
 * relief from cues in the picture (brightness, colour, subject mask, distance to the silhouette, a supplied depth
 * map) or from procedural noise. The result is an artistic depth map, not a measurement.
 *
 * An optional AI depth model can be plugged in with registerDepthProvider(); when it is missing or returns nothing,
 * the "auto" method falls back to the heuristic below.
 */
import { fbm } from "../../studio3d/math";
import type { DepthConfig } from "../core/types";
import { boxBlur, percentile } from "./ImageAnalyzer";
import type { AnalysisMaps, RGBAImage } from "./ImageAnalyzer";

export type DepthProvider = (image: RGBAImage) => Promise<Float32Array | null> | Float32Array | null;

let provider: DepthProvider | null = null;
/** Registers (or clears, with null) an optional model-based depth estimator. It must return width*height values, 0..1, near = 1. */
export function registerDepthProvider(fn: DepthProvider | null): void {
  provider = fn;
}
export const hasDepthProvider = (): boolean => provider !== null;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Bilinear resample of a single-channel map. */
export function resampleGray(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  if (sw === dw && sh === dh) return src.slice();
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy), y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx), x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
      const b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
      out[y * dw + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

/** Luminance of an RGBA image as a 0..1 map. */
export function grayOf(img: RGBAImage): Float32Array {
  const n = img.width * img.height;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (0.2126 * img.data[i * 4] + 0.7152 * img.data[i * 4 + 1] + 0.0722 * img.data[i * 4 + 2]) / 255;
  return out;
}

function hueOf(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d < 1e-5) return 0;
  let h: number;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h /= 6;
  return h < 0 ? h + 1 : h;
}

/** Stretches a map to 0..1 between its 2nd and 98th percentile. */
function stretch(values: Float32Array): void {
  const hi = percentile(values, 0.98);
  let lo = Infinity;
  for (let i = 0; i < values.length; i++) if (values[i] < lo) lo = values[i];
  const span = hi - lo;
  if (span < 1e-4) return;
  for (let i = 0; i < values.length; i++) values[i] = clamp01((values[i] - lo) / span);
}

function autoDepth(img: RGBAImage, maps: AnalysisMaps): Float32Array {
  const { width: w, height: h } = maps;
  const n = w * h;
  const big = Math.max(2, Math.round(Math.max(w, h) * 0.05));
  const subject = maps.subject.slice();
  boxBlur(subject, w, h, big, 3);
  const detail = maps.detail.slice();
  boxBlur(detail, w, h, big, 2);
  const luma = maps.luma.slice();
  boxBlur(luma, w, h, big, 2);
  const out = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ground = y / (h - 1 || 1); // lower in the frame = nearer
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      out[i] = 0.4 * subject[i] + 0.22 * ground + 0.24 * detail[i] + 0.14 * (1 - Math.abs(luma[i] - 0.5) * 2);
    }
  }
  void img;
  stretch(out);
  return out;
}

export interface DepthResult {
  depth: Float32Array;
  width: number;
  height: number;
}

/** Computes the baked depth map (0..1, 1 = near) for one analysed image. `imported` is an optional user depth map. */
export async function estimateDepth(img: RGBAImage, maps: AnalysisMaps, cfg: DepthConfig, seed: number, imported?: RGBAImage | null): Promise<DepthResult> {
  const { width: w, height: h } = maps;
  const n = w * h;
  let depth: Float32Array = new Float32Array(n);
  switch (cfg.method) {
    case "flat":
      depth.fill(0.5);
      break;
    case "depthmap":
      if (imported) depth = resampleGray(grayOf(imported), imported.width, imported.height, w, h);
      else depth.fill(0.5);
      break;
    case "brightness":
      depth.set(maps.luma);
      break;
    case "color": {
      for (let i = 0; i < n; i++) {
        const r = img.data[i * 4] / 255, g = img.data[i * 4 + 1] / 255, b = img.data[i * 4 + 2] / 255;
        const warm = Math.cos(2 * Math.PI * (hueOf(r, g, b) - 0.04)); // red/orange advance, blue/cyan recede
        depth[i] = clamp01(0.5 + 0.5 * (warm * maps.sat[i] * 0.85 + (maps.luma[i] - 0.5) * 0.5));
      }
      break;
    }
    case "noise": {
      const s = Math.max(0.2, cfg.noiseScale) * 3;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) depth[y * w + x] = fbm((x / w) * s + seed * 0.37, (y / h) * s, seed * 0.11);
      stretch(depth);
      break;
    }
    case "auto": {
      let modelled: Float32Array | null = null;
      if (provider) {
        try {
          const result = await provider(img);
          if (result && result.length === n) modelled = result;
        } catch {
          modelled = null;
        }
      }
      depth = modelled ?? autoDepth(img, maps);
      break;
    }
    case "volume": {
      let maxD = 1;
      for (let i = 0; i < n; i++) if (maps.dist[i] > maxD) maxD = maps.dist[i];
      for (let i = 0; i < n; i++) depth[i] = maps.subject[i] > 0.5 ? Math.sqrt(clamp01(maps.dist[i] / maxD)) : 0;
      break;
    }
  }

  if (cfg.noise > 0 && cfg.method !== "noise") {
    const s = Math.max(0.2, cfg.noiseScale) * 6;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) depth[y * w + x] += (fbm((x / w) * s + 9.1, (y / h) * s + seed * 0.21, 3.7) - 0.5) * cfg.noise;
  }
  // Depth map resolution: block-average then smooth, so low values give a terraced relief.
  const res = Math.min(1, Math.max(0.05, cfg.resolution));
  if (res < 0.99) {
    const dw = Math.max(4, Math.round(w * res)), dh = Math.max(4, Math.round(h * res));
    depth = resampleGray(resampleGray(depth, w, h, dw, dh), dw, dh, w, h);
  }
  if (cfg.smoothing > 0) boxBlur(depth, w, h, cfg.smoothing * Math.max(w, h) * 0.03, 3);
  for (let i = 0; i < n; i++) depth[i] = clamp01(depth[i]);
  return { depth, width: w, height: h };
}

/** Depth gradient per world unit (image height = 2), used for lighting and parallax shading. */
export function depthGradient(depth: Float32Array, w: number, h: number): { gx: Float32Array; gy: Float32Array } {
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  const perWorld = h / 2; // pixels per world unit
  const at = (x: number, y: number) => depth[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      gx[i] = Math.max(-8, Math.min(8, ((at(x + 1, y) - at(x - 1, y)) * 0.5) * perWorld));
      gy[i] = Math.max(-8, Math.min(8, (-(at(x, y + 1) - at(x, y - 1)) * 0.5) * perWorld)); // world y points up
    }
  }
  return { gx, gy };
}

/** The z a particle with this raw depth ends up at, given live depth settings. Mirrors the vertex shader. */
export function depthToZ(
  raw: number,
  cfg: Pick<DepthConfig, "invert" | "offset" | "rangeMin" | "rangeMax" | "strength"> & Partial<Pick<DepthConfig, "thickness" | "falloff" | "distortion">>,
  x = 0, y = 0, rz = 0.5,
): number {
  let d = cfg.invert ? 1 - raw : raw;
  const span = Math.max(1e-4, cfg.rangeMax - cfg.rangeMin);
  d = clamp01((d - cfg.rangeMin) / span);
  // Falloff relaxes the relief towards the picture's edges; thickness spreads particles through a slab; distortion bows the sheet.
  const r = Math.hypot(x, y);
  const t = clamp01((r - 0.4) / 0.8);
  const att = 1 - (cfg.falloff ?? 0) * t * t * (3 - 2 * t);
  return (d - 0.5 + cfg.offset) * cfg.strength * att + (rz - 0.5) * (cfg.thickness ?? 0) + (cfg.distortion ?? 0) * 0.5 * r * r;
}
