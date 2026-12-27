/**
 * Frame-by-frame video export.
 *
 * Each frame is rendered with a fixed time step, handed to the browser's video encoder (WebCodecs) with its exact timestamp,
 * and only then is the next one rendered. A slow GPU therefore makes the export take longer, but never makes the video stutter,
 * run at the wrong speed or lose frames. If the device refuses (encoder error, lost graphics context), the export starts again
 * with safer settings. Browsers without WebCodecs fall back to real-time recording (capture.ts).
 */
import type { ImageProject } from "../core/types";
import { StudioRuntime } from "../runtime/StudioRuntime";
import { MainThreadSampler } from "../workers/SamplerBackend";
import { pickVideoType, recordVideo } from "./capture";
import { muxMp4, muxWebm } from "./muxers";
import type { ColorInfo, EncodedFrame } from "./muxers";
import { avcCodec, exportAttempts, fitVideoSize, particleFraction, videoBitrate, vp9Codec } from "./videoPlan";
import type { Attempt, H264Profile, VideoDetail, VideoQuality } from "./videoPlan";

export interface VideoSpec {
  width: number;
  height: number;
  fps: number;
  duration: number;
  quality: VideoQuality;
  detail: VideoDetail;
  signal?: AbortSignal;
  onProgress?: (p: VideoProgress) => void;
}

export interface VideoProgress {
  done: number;
  total: number;
  stage: "preparing" | "rendering" | "saving" | "recording";
  /** 1 for the first try; higher while retrying with safer settings. */
  attempt: number;
  secondsLeft: number | null;
}

export interface VideoResult {
  blob: Blob;
  extension: "mp4" | "webm";
  width: number;
  height: number;
  fps: number;
  frames: number;
  /** True when it was recorded in real time because the browser cannot encode frame by frame. */
  realtime: boolean;
  /** What had to differ from the request. */
  notes: string[];
}

export const canEncodeFrames = (): boolean => typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";

export function isMobileDevice(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(pointer: coarse)").matches && Math.min(window.screen.width, window.screen.height) < 1100;
}

interface Codec { container: "mp4" | "webm"; config: VideoEncoderConfig }

/** Every encoder setup the browser says it supports for this size, best first: H.264 MP4 plays everywhere, then WebM. */
async function supportedCodecs(width: number, height: number, fps: number, bitrate: number, software: boolean): Promise<Codec[]> {
  const base = { width, height, framerate: fps, bitrate, latencyMode: "quality" as const };
  const wanted: Codec[] = [
    ...(["high", "main", "baseline"] as H264Profile[]).map((p): Codec => ({ container: "mp4", config: { ...base, codec: avcCodec(p, width, height, fps, bitrate), avc: { format: "avc" } } })),
    { container: "webm", config: { ...base, codec: vp9Codec(width, height, fps) } },
    { container: "webm", config: { ...base, codec: "vp8" } },
  ];
  const out: Codec[] = [];
  for (const c of wanted) {
    const config: VideoEncoderConfig = software ? { ...c.config, hardwareAcceleration: "prefer-software" } : c.config;
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) out.push({ container: c.container, config });
    } catch { /* an unknown codec string throws on some browsers */ }
  }
  return out;
}

const abortError = () => new DOMException("Export cancelled", "AbortError");
const checkAbort = (signal?: AbortSignal) => { if (signal?.aborted) throw abortError(); };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Yields to the event loop without the 4 ms timer clamp. */
const nextTask = () => new Promise<void>((resolve) => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
  channel.port2.postMessage(null);
});

/** Phones drop the graphics context and the encoder of hidden pages, so the export pauses until the page is visible. */
async function whileVisible(signal?: AbortSignal): Promise<boolean> {
  if (typeof document === "undefined" || !document.hidden) return false;
  while (document.hidden) { checkAbort(signal); await sleep(250); }
  return true;
}

/** Keeps the screen on during a long export. */
function keepAwake(): () => void {
  type Lock = { release(): Promise<void> };
  const api = (navigator as unknown as { wakeLock?: { request(type: "screen"): Promise<Lock> } }).wakeLock;
  let lock: Lock | null = null;
  let done = false;
  const acquire = () => {
    if (done || !api || document.hidden) return;
    api.request("screen").then((l) => { if (done) void l.release(); else lock = l; }, () => undefined);
  };
  document.addEventListener("visibilitychange", acquire);
  acquire();
  return () => {
    done = true;
    document.removeEventListener("visibilitychange", acquire);
    void lock?.release().catch(() => undefined);
  };
}

/** Waits until the GPU has finished the queued work, so a slow one never piles up frames until the driver gives up. */
async function gpuIdle(runtime: StudioRuntime, signal?: AbortSignal): Promise<void> {
  const gl = runtime.renderer.gl;
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  if (!sync) return nextTask();
  const started = performance.now();
  try {
    do {
      await nextTask();
      checkAbort(signal);
      if (gl.isContextLost()) throw new Error("The graphics context was lost");
      if (performance.now() - started > 4) await sleep(2);
    } while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - started < 30_000);
  } finally {
    gl.deleteSync(sync);
  }
}

/** Waits for `ready()`; fails if the encoder reports an error or produces nothing for a long time. */
async function waitForEncoder(ready: () => boolean, state: { error: Error | null; progressAt: number }, signal?: AbortSignal): Promise<void> {
  state.progressAt = performance.now();
  let spins = 0;
  while (!ready()) {
    checkAbort(signal);
    if (state.error) throw state.error;
    if (await whileVisible(signal)) state.progressAt = performance.now();
    if (performance.now() - state.progressAt > 20_000) throw new Error("The video encoder stopped responding");
    await (spins++ < 4 ? nextTask() : sleep(4));
  }
  if (state.error) throw state.error;
}

async function openRuntime(project: ImageProject, width: number, height: number): Promise<{ runtime: StudioRuntime; canvas: HTMLCanvasElement }> {
  const canvas = document.createElement("canvas");
  const runtime = new StudioRuntime(canvas, project, { sampler: new MainThreadSampler(true), preserveDrawingBuffer: true });
  try {
    runtime.resize(width, height, 1);
    await runtime.whenReady();
    const failed = [...runtime.layerStates.values()].includes("error");
    if (failed || (project.layers.some((l) => l.visible && l.assets.length) && runtime.totalParticles === 0)) throw new Error("The particles could not be prepared on this device");
    // Custom particle shapes load as images; give them a moment so the first frames already use them.
    if (project.layers.some((l) => l.appearance.shape === "custom")) { runtime.advance(0, { transparent: false, fraction: 0.15 }); await sleep(250); }
    return { runtime, canvas };
  } catch (e) {
    runtime.dispose();
    throw e;
  }
}

function frameSource(canvas: HTMLCanvasElement, copy: boolean): () => HTMLCanvasElement {
  if (!copy) return () => canvas;
  const flat = document.createElement("canvas");
  flat.width = canvas.width;
  flat.height = canvas.height;
  const ctx = flat.getContext("2d", { alpha: false });
  if (!ctx) return () => canvas;
  return () => { ctx.drawImage(canvas, 0, 0); return flat; };
}

async function encodeAttempt(project: ImageProject, spec: VideoSpec, attempt: Attempt, codec: Codec, number: number, seen: { hidden: boolean }): Promise<VideoResult> {
  const { fps, signal } = spec;
  const { width, height } = attempt;
  const total = Math.max(1, Math.round(spec.duration * fps));
  const mobile = isMobileDevice();
  const source = mobile || attempt.detail !== "full" && number > 1
    ? { ...project, render: { ...project.render, renderScale: Math.min(1, project.render.renderScale) } }
    : project;
  spec.onProgress?.({ done: 0, total, stage: "preparing", attempt: number, secondsLeft: null });
  const { runtime, canvas } = await openRuntime(source, width, height);
  const frames: EncodedFrame[] = [];
  const state: { error: Error | null; progressAt: number } = { error: null, progressAt: 0 };
  const info: { avcC: Uint8Array | null; color: ColorInfo | undefined } = { avcC: null, color: undefined };
  let encoder: VideoEncoder | null = null;
  try {
    encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        frames.push({ data, key: chunk.type === "key", timestamp: chunk.timestamp });
        const d = meta?.decoderConfig?.description;
        if (d) info.avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
        if (meta?.decoderConfig?.colorSpace) info.color = meta.decoderConfig.colorSpace as ColorInfo;
        state.progressAt = performance.now();
      },
      error: (e) => { state.error = e; },
    });
    encoder.configure(codec.config);

    const fraction = particleFraction(runtime.totalParticles, attempt.detail, mobile);
    const grab = frameSource(canvas, attempt.copy);
    runtime.playback.seek(0);
    runtime.playback.play();
    runtime.bake();
    runtime.advance(0, { transparent: false, fraction });
    await gpuIdle(runtime, signal);

    const started = performance.now();
    let paused = 0;
    let reported = 0;
    const keyEvery = Math.max(1, Math.round(fps * 2));
    for (let i = 0; i < total; i++) {
      checkAbort(signal);
      const before = performance.now();
      if (await whileVisible(signal)) { seen.hidden = true; paused += performance.now() - before; }
      if (state.error) throw state.error;
      if (runtime.renderer.isLost || runtime.renderer.gl.isContextLost()) throw new Error("The graphics context was lost");

      runtime.advance(1 / fps, { transparent: false, fraction });
      const timestamp = Math.round((i * 1e6) / fps);
      const frame = new VideoFrame(grab(), { timestamp, duration: Math.round(1e6 / fps), alpha: "discard" });
      try { encoder.encode(frame, { keyFrame: i % keyEvery === 0 }); } finally { frame.close(); }

      await gpuIdle(runtime, signal);
      await waitForEncoder(() => (encoder as VideoEncoder).encodeQueueSize <= 2, state, signal);

      const now = performance.now();
      if (now - reported > 150 || i === total - 1) {
        reported = now;
        const perFrame = (now - started - paused) / (i + 1);
        spec.onProgress?.({ done: i + 1, total, stage: "rendering", attempt: number, secondsLeft: i < 5 ? null : Math.ceil((perFrame * (total - i - 1)) / 1000) });
        await sleep(0); // let the progress bar paint
      }
    }

    spec.onProgress?.({ done: total, total, stage: "saving", attempt: number, secondsLeft: null });
    let flushed = false;
    encoder.flush().then(() => { flushed = true; }, (e: Error) => { state.error = e; });
    await waitForEncoder(() => flushed, state, signal);
    if (frames.length !== total) throw new Error(`The encoder returned ${frames.length} of ${total} frames`);

    let blob: Blob;
    if (codec.container === "mp4") {
      if (!info.avcC) throw new Error("The encoder did not describe its H.264 stream");
      blob = muxMp4({ width, height, fps, frames, avcC: info.avcC, color: info.color });
    } else {
      blob = muxWebm({ width, height, fps, frames, codec: codec.config.codec === "vp8" ? "V_VP8" : "V_VP9" });
    }
    return { blob, extension: codec.container, width, height, fps, frames: total, realtime: false, notes: [] };
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    runtime.dispose();
  }
}

async function recordFallback(project: ImageProject, spec: VideoSpec): Promise<VideoResult> {
  const { width, height } = fitVideoSize(spec.width, spec.height, isMobileDevice() ? 1280 : 3840);
  const total = Math.max(1, Math.round(spec.duration * spec.fps));
  const particles = project.layers.reduce((n, l) => n + (l.visible ? l.sampling.count : 0), 0);
  const { blob, type } = await recordVideo(project, {
    width, height, transparent: false, fraction: particleFraction(particles, spec.detail, isMobileDevice()), fps: spec.fps, duration: spec.duration, signal: spec.signal,
    bitrate: videoBitrate(width, height, spec.fps, spec.quality),
    onProgress: (done, t) => spec.onProgress?.({ done, total: t, stage: "recording", attempt: 1, secondsLeft: null }),
  });
  return {
    blob, extension: type.startsWith("video/mp4") ? "mp4" : "webm", width, height, fps: spec.fps, frames: total, realtime: true,
    notes: ["This browser cannot encode frame by frame, so it recorded in real time. A slow device may stutter; updating the browser fixes this."],
  };
}

export async function exportVideo(project: ImageProject, spec: VideoSpec): Promise<VideoResult> {
  checkAbort(spec.signal);
  const release = keepAwake();
  try {
    let lastError: unknown = null;
    let number = 0;
    let anyCodec = false;
    if (canEncodeFrames()) {
      const requested = fitVideoSize(spec.width, spec.height);
      for (const attempt of exportAttempts(spec.width, spec.height, spec.detail)) {
        const bitrate = videoBitrate(attempt.width, attempt.height, spec.fps, spec.quality);
        const codecs = await supportedCodecs(attempt.width, attempt.height, spec.fps, bitrate, attempt.software);
        if (!codecs.length) continue;
        anyCodec = true;
        // A retry also moves down the codec list: High profile first, simpler ones after a failure.
        const codec = codecs[Math.min(number, codecs.length - 1)];
        // An interruption (app switched away) is not the settings' fault: give the same ones a second chance.
        for (let again = 0; again < 2; again++) {
          const seen = { hidden: false };
          number++;
          try {
            const result = await encodeAttempt(project, spec, attempt, codec, number, seen);
            if (result.width !== requested.width || result.height !== requested.height) result.notes.push(`This device could not encode ${requested.width} × ${requested.height}, so the video is ${result.width} × ${result.height}.`);
            return result;
          } catch (e) {
            if (e instanceof DOMException && e.name === "AbortError") throw e;
            lastError = e;
            console.warn(`Video export attempt ${number} failed`, e);
            await sleep(400); // let the browser release GPU memory and the encoder
            if (!seen.hidden) break;
          }
        }
      }
    }
    if (!anyCodec && pickVideoType()) return await recordFallback(project, spec);
    const why = lastError instanceof Error ? lastError.message : "this browser has no usable video encoder";
    throw new Error(`Video export failed (${why}). Close other apps, then try 30 fps or a smaller size.`);
  } finally {
    release();
  }
}
