/**
 * Browser-side image I/O: importing files, rasterising text and shapes into assets, and decoding stored assets back into
 * pixel arrays at the sampling resolution. (Needs a DOM; the sampling maths itself runs anywhere.)
 */
import { fingerprint, newId } from "../core/defaults";
import type { AssetSpec, ImageAsset, ShapeKind } from "../core/types";
import type { RGBAImage } from "./ImageAnalyzer";

export const MAX_ASSET_SIDE = 1536;

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

async function loadBitmap(source: Blob | string): Promise<{ draw: CanvasImageSource; width: number; height: number; close(): void }> {
  if (typeof source !== "string" && typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(source);
      return { draw: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch { /* fall through to <img> */ }
  }
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  const img = new Image();
  img.decoding = "async";
  img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("The image could not be decoded")); img.src = url; });
  return { draw: img, width: img.naturalWidth, height: img.naturalHeight, close: () => { if (typeof source !== "string") URL.revokeObjectURL(url); } };
}

function hasTransparency(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  const data = ctx.getImageData(0, 0, w, h).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

/** Encodes a canvas as JPEG (opaque photos) or PNG (anything with transparency). */
export function encodeCanvas(canvas: HTMLCanvasElement, quality = 0.92): string {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const transparent = ctx ? hasTransparency(ctx, canvas.width, canvas.height) : true;
  return transparent ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", quality);
}

/** Imports a File/Blob/URL: downscales to MAX_ASSET_SIDE and stores it compactly. */
export async function loadImageAsset(source: Blob | string, name = "Image", maxSide = MAX_ASSET_SIDE): Promise<ImageAsset> {
  const bmp = await loadBitmap(source);
  try {
    const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const c = canvasOf(bmp.width * k, bmp.height * k);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D is not available");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp.draw, 0, 0, c.width, c.height);
    return { id: newId("as"), name: name.replace(/\.[a-z0-9]+$/i, ""), kind: "image", width: c.width, height: c.height, dataUrl: encodeCanvas(c) };
  } finally {
    bmp.close();
  }
}

/** Imports a depth map: stored as a grayscale PNG at the same size as `asset` (resampled). */
export async function loadDepthFor(asset: ImageAsset, source: Blob | string): Promise<ImageAsset> {
  const bmp = await loadBitmap(source);
  try {
    const c = canvasOf(asset.width, asset.height);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas 2D is not available");
    ctx.drawImage(bmp.draw, 0, 0, c.width, c.height);
    return { ...asset, depthUrl: c.toDataURL("image/png") };
  } finally {
    bmp.close();
  }
}

/* ───────────────────────────── text and shapes ───────────────────────────── */

const TEXT_GRADIENT: [string, string] = ["#ffffff", "#8fc9ff"];

export function rasterizeText(value: string, font = "Inter, Helvetica, Arial, sans-serif", weight = 800, name?: string): ImageAsset {
  const text = value.trim() || "Text";
  const size = 320;
  const probe = canvasOf(8, 8).getContext("2d")!;
  probe.font = `${weight} ${size}px ${font}`;
  const lines = text.split("\n").slice(0, 4);
  const width = Math.max(...lines.map((l) => probe.measureText(l).width));
  const pad = size * 0.25;
  const lineH = size * 1.05;
  const w = Math.min(2048, Math.ceil(width + pad * 2)), h = Math.ceil(lineH * lines.length + pad * 2);
  const k = Math.min(1, MAX_ASSET_SIDE / Math.max(w, h));
  const c = canvasOf(w * k, h * k);
  const ctx = c.getContext("2d")!;
  ctx.scale(k, k);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, TEXT_GRADIENT[0]); g.addColorStop(1, TEXT_GRADIENT[1]);
  ctx.fillStyle = g;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((line, i) => ctx.fillText(line, Math.min(2048, width + pad * 2) / 2, pad + lineH * (i + 0.5)));
  const spec: AssetSpec = { text: { value: text, font, weight } };
  return { id: newId("as"), name: name ?? text.split("\n")[0].slice(0, 24), kind: "text", width: c.width, height: c.height, dataUrl: c.toDataURL("image/png"), spec };
}

export const SHAPE_KINDS: ShapeKind[] = ["circle", "ring", "heart", "star", "spiral", "grid", "triangle", "burst"];

export function rasterizeShape(kind: ShapeKind, name?: string): ImageAsset {
  const s = 768;
  const c = canvasOf(s, s);
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, s, s);
  g.addColorStop(0, "#ffd9a0"); g.addColorStop(0.5, "#ff7a59"); g.addColorStop(1, "#6a5cff");
  ctx.fillStyle = g; ctx.strokeStyle = g;
  const cx = s / 2, cy = s / 2, R = s * 0.4;
  ctx.beginPath();
  switch (kind) {
    case "circle": ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill(); break;
    case "ring": ctx.lineWidth = R * 0.32; ctx.arc(cx, cy, R * 0.84, 0, Math.PI * 2); ctx.stroke(); break;
    case "heart":
      ctx.moveTo(cx, cy + R * 0.9);
      ctx.bezierCurveTo(cx - R * 1.6, cy - R * 0.1, cx - R * 0.8, cy - R * 1.2, cx, cy - R * 0.45);
      ctx.bezierCurveTo(cx + R * 0.8, cy - R * 1.2, cx + R * 1.6, cy - R * 0.1, cx, cy + R * 0.9);
      ctx.fill(); break;
    case "star":
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? R * 0.42 : R * 1.05; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      ctx.closePath(); ctx.fill(); break;
    case "spiral":
      ctx.lineWidth = R * 0.12; ctx.lineCap = "round";
      for (let t = 0; t < 6 * Math.PI; t += 0.05) { const r = (t / (6 * Math.PI)) * R * 1.05; ctx.lineTo(cx + Math.cos(t) * r, cy + Math.sin(t) * r); }
      ctx.stroke(); break;
    case "grid":
      ctx.lineWidth = R * 0.06;
      for (let i = -3; i <= 3; i++) { ctx.moveTo(cx + (i * R) / 3, cy - R); ctx.lineTo(cx + (i * R) / 3, cy + R); ctx.moveTo(cx - R, cy + (i * R) / 3); ctx.lineTo(cx + R, cy + (i * R) / 3); }
      ctx.stroke(); break;
    case "triangle": ctx.moveTo(cx, cy - R); ctx.lineTo(cx + R * 0.95, cy + R * 0.7); ctx.lineTo(cx - R * 0.95, cy + R * 0.7); ctx.closePath(); ctx.fill(); break;
    case "burst":
      for (let i = 0; i < 24; i++) { const a = (i * Math.PI) / 12, r = i % 2 ? R * 0.55 : R * 1.05; ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
      ctx.closePath(); ctx.fill(); break;
  }
  return { id: newId("as"), name: name ?? kind[0].toUpperCase() + kind.slice(1), kind: "shape", width: s, height: s, dataUrl: c.toDataURL("image/png"), spec: { shape: { kind } } };
}

/* ───────────────────────────── decoding for the sampler ───────────────────────────── */

const decoded = new Map<string, Promise<RGBAImage>>();

/** Pixels of an asset, scaled so the longest side is at most `resolution` (never upscaled). */
export function decodeAsset(asset: ImageAsset, resolution: number, which: "color" | "depth" = "color"): Promise<RGBAImage> {
  const url = which === "depth" ? asset.depthUrl ?? "" : asset.dataUrl;
  const key = `${asset.id}:${which}:${fingerprint(url)}:${Math.round(resolution)}`;
  let hit = decoded.get(key);
  if (!hit) {
    hit = (async () => {
      const bmp = await loadBitmap(url);
      try {
        const k = Math.min(1, resolution / Math.max(bmp.width, bmp.height));
        const c = canvasOf(bmp.width * k, bmp.height * k);
        const ctx = c.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas 2D is not available");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bmp.draw, 0, 0, c.width, c.height);
        const data = ctx.getImageData(0, 0, c.width, c.height);
        return { width: c.width, height: c.height, data: data.data };
      } finally {
        bmp.close();
      }
    })();
    decoded.set(key, hit);
    if (decoded.size > 24) decoded.delete(decoded.keys().next().value as string);
    hit.catch(() => decoded.delete(key));
  }
  return hit;
}

/** A short key that changes when the asset's pixels do. */
export const assetKey = (asset: ImageAsset | undefined): string => (asset ? `${asset.id}:${fingerprint(asset.dataUrl)}:${asset.depthUrl ? fingerprint(asset.depthUrl) : ""}` : "none");

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
