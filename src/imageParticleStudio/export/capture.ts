/**
 * Browser-side exports that render with a dedicated runtime at the requested size, so the editor viewport is never
 * disturbed: still images (custom resolution, transparent), PNG sequences and WebM video. Frames advance with a fixed time step,
 * so the result is the same on every machine regardless of how fast it renders.
 */
import { projectSettleTime } from "../core/emitter";
import type { ImageProject } from "../core/types";
import { StudioRuntime } from "../runtime/StudioRuntime";
import { MainThreadSampler } from "../workers/SamplerBackend";

export const MAX_EXPORT_SIDE = 8192;

export interface RenderSpec {
  width: number;
  height: number;
  transparent: boolean;
  /** Timeline time to render at (stills). */
  time?: number;
  /** Shader clock to render at, so micro-motion and emission match what the editor showed. Default: when the emission has built up. */
  clock?: number;
}

export const clampSize = (n: number): number => Math.max(16, Math.min(MAX_EXPORT_SIDE, Math.round(n) || 16));

export function pixelsToBlob(img: { width: number; height: number; data: Uint8ClampedArray }, type = "image/png"): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas 2D is not available"));
  ctx.putImageData(new ImageData(img.data as unknown as Uint8ClampedArray<ArrayBuffer>, img.width, img.height), 0, 0);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error("The image could not be encoded"))), type));
}

async function openRuntime(project: ImageProject, spec: RenderSpec, preserve: boolean): Promise<{ runtime: StudioRuntime; canvas: HTMLCanvasElement }> {
  const canvas = document.createElement("canvas");
  const runtime = new StudioRuntime(canvas, project, { sampler: new MainThreadSampler(true), preserveDrawingBuffer: preserve });
  runtime.resize(clampSize(spec.width), clampSize(spec.height), 1);
  await runtime.whenReady();
  return { runtime, canvas };
}

/** Renders one still of the project at `spec.width × spec.height`. */
export async function renderStill(project: ImageProject, spec: RenderSpec, warmupFrames = 10): Promise<Blob> {
  const { runtime } = await openRuntime(project, spec, true);
  try {
    runtime.playback.seek(spec.time ?? 0);
    runtime.bake();
    // Without an explicit clock, stills show the emission once it has built up (the animation itself starts with a clean image).
    runtime.clock = spec.clock ?? projectSettleTime(project);
    for (let i = 0; i < warmupFrames; i++) runtime.advance(1 / 60, { transparent: spec.transparent, fraction: 1 });
    return await pixelsToBlob(runtime.capture({ transparent: spec.transparent }));
  } finally {
    runtime.dispose();
  }
}

export interface SequenceSpec extends RenderSpec {
  fps: number;
  /** Seconds to render (defaults to the timeline duration). */
  duration: number;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

const frameCount = (s: SequenceSpec): number => Math.max(1, Math.round(s.duration * s.fps));

/** Renders a PNG per frame; `onFrame` receives each one (and may throw to abort). */
export async function renderSequence(project: ImageProject, spec: SequenceSpec, onFrame: (index: number, png: Blob) => void | Promise<void>): Promise<void> {
  const { runtime } = await openRuntime(project, spec, true);
  try {
    const n = frameCount(spec);
    runtime.playback.seek(0);
    runtime.playback.play();
    runtime.bake();
    runtime.advance(0, { transparent: spec.transparent, fraction: 1 });
    for (let i = 0; i < n; i++) {
      if (spec.signal?.aborted) throw new DOMException("Export cancelled", "AbortError");
      runtime.advance(1 / spec.fps, { transparent: spec.transparent, fraction: 1 });
      await onFrame(i, await pixelsToBlob(runtime.capture({ transparent: spec.transparent })));
      spec.onProgress?.(i + 1, n);
      if (i % 4 === 3) await new Promise<void>((r) => setTimeout(r, 0));
    }
  } finally {
    runtime.dispose();
  }
}

export const VIDEO_TYPES = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"] as const;

export function pickVideoType(): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  return VIDEO_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}

/**
 * Real-time fallback for browsers without WebCodecs (video.ts is the normal path). Frames are rendered with a fixed step and handed to MediaRecorder one at a time at
 * wall-clock pace, so a 6 s clip takes about 6 s (plus start-up) to record.
 */
export async function recordVideo(project: ImageProject, spec: SequenceSpec & { bitrate?: number; fraction?: number }): Promise<{ blob: Blob; type: string }> {
  const type = pickVideoType();
  if (!type) throw new Error("This browser cannot record video. Use the PNG sequence export instead.");
  const { runtime, canvas } = await openRuntime(project, spec, false);
  let stream: MediaStream | null = null;
  try {
    stream = canvas.captureStream(spec.fps);
    const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
    const pixels = spec.width * spec.height;
    const adaptiveBitrate = pixels >= 3840 * 2160 ? 35_000_000 : pixels >= 1920 * 1080 ? 18_000_000 : 10_000_000;
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: spec.bitrate ?? adaptiveBitrate });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    const stopped = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error("Recording failed")); });
    const n = frameCount(spec);
    runtime.playback.seek(0);
    runtime.playback.play();
    runtime.bake();
    const look = { transparent: false, fraction: spec.fraction ?? 1 };
    runtime.advance(0, look);
    recorder.start(1000);
    const frameMs = 1000 / spec.fps;
    let nextFrame = performance.now();
    for (let i = 0; i < n; i++) {
      if (spec.signal?.aborted) { recorder.stop(); await stopped.catch(() => undefined); throw new DOMException("Export cancelled", "AbortError"); }
      runtime.advance(1 / spec.fps, look);
      track.requestFrame?.();
      spec.onProgress?.(i + 1, n);
      nextFrame += frameMs;
      const renderOverrun = nextFrame - performance.now();
      await new Promise<void>((r) => setTimeout(r, Math.max(0, renderOverrun)));
      if (i % 30 === 29) await new Promise<void>((r) => setTimeout(r, 0));
    }
    await new Promise<void>((r) => setTimeout(r, 200));
    if (recorder.state !== "inactive") recorder.stop();
    await stopped;
    if (!chunks.length) throw new Error("The browser produced no video data. Try a smaller resolution or PNG sequence.");
    return { blob: new Blob(chunks, { type: type.split(";")[0] }), type };
  } finally {
    stream?.getTracks().forEach((track) => track.stop());
    runtime.dispose();
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // A phone may ask "download this file?" first, so the address has to outlive that question.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const downloadText = (text: string, filename: string, type = "text/plain"): void => downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), filename);
