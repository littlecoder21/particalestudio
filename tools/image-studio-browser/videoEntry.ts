/** Browser side of videoCheck.mts: runs the real video export, optionally with a fault injected, and hands the file to Node. */
import { defaultProject } from "../../src/imageParticleStudio/core/defaults";
import { renderSequence } from "../../src/imageParticleStudio/export/capture";
import { exportVideo, isMobileDevice } from "../../src/imageParticleStudio/export/video";
import type { VideoDetail, VideoQuality } from "../../src/imageParticleStudio/export/videoPlan";
import { makeDemoAsset } from "../../src/imageParticleStudio/image/demoImage";
import { addLayerWithAsset } from "../../src/imageParticleStudio/state/operations";

export type Fault = "none" | "loseContext" | "encoderError" | "noH264" | "noWebCodecs" | "cancel" | "alwaysFail";

interface Options { width: number; height: number; fps: number; duration: number; count: number; quality?: VideoQuality; detail?: VideoDetail; fault?: Fault }

let lastGl: WebGL2RenderingContext | null = null;
const realGetContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, attrs?: unknown) {
  const ctx = realGetContext.call(this, type, attrs as never);
  if (type === "webgl2" && ctx) lastGl = ctx as WebGL2RenderingContext;
  return ctx;
} as typeof realGetContext;

const project = (count: number) => {
  const p = addLayerWithAsset(defaultProject("2d"), makeDemoAsset());
  p.layers[0].sampling.count = count;
  return p;
};

const toDataUrl = (blob: Blob) => new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsDataURL(blob); });

function inject(fault: Fault): void {
  if (fault === "noWebCodecs") (window as unknown as { VideoEncoder?: unknown }).VideoEncoder = undefined;
  if (fault === "noH264") {
    const real = VideoEncoder.isConfigSupported.bind(VideoEncoder);
    VideoEncoder.isConfigSupported = async (c) => (c.codec.startsWith("avc1") ? { supported: false, config: c } : real(c));
  }
  if (fault === "encoderError" || fault === "alwaysFail") {
    const real = VideoEncoder.prototype.encode;
    let calls = 0;
    VideoEncoder.prototype.encode = function (this: VideoEncoder, frame, options) {
      if (++calls === 5 || fault === "alwaysFail") throw new DOMException("injected encoder failure", "EncodingError");
      real.call(this, frame, options);
    };
  }
}

const api = {
  async run(o: Options) {
    inject(o.fault ?? "none");
    const stages: string[] = [];
    let attempts = 1, lost = false;
    const abort = new AbortController();
    const started = performance.now();
    try {
      const r = await exportVideo(project(o.count), {
        width: o.width, height: o.height, fps: o.fps, duration: o.duration, quality: o.quality ?? "high", detail: o.detail ?? "auto", signal: abort.signal,
        onProgress: (p) => {
          attempts = Math.max(attempts, p.attempt);
          if (stages[stages.length - 1] !== p.stage) stages.push(p.stage);
          if (p.stage === "rendering" && o.fault === "cancel") abort.abort();
          if (p.stage === "rendering" && o.fault === "loseContext" && !lost) { lost = true; lastGl?.getExtension("WEBGL_lose_context")?.loseContext(); }
        },
      });
      return { ok: true as const, data: await toDataUrl(r.blob), width: r.width, height: r.height, frames: r.frames, ext: r.extension, realtime: r.realtime, notes: r.notes, stages, attempts, mobile: isMobileDevice(), seconds: (performance.now() - started) / 1000 };
    } catch (e) {
      return { ok: false as const, error: `${(e as Error).name}: ${(e as Error).message}`, stages, attempts };
    }
  },
  /** The same frames rendered losslessly, to measure what the video codec costs. */
  async lossless(o: Options) {
    const out: string[] = [];
    await renderSequence(project(o.count), { width: o.width, height: o.height, transparent: false, fps: o.fps, duration: o.duration }, async (_i, png) => { out.push(await toDataUrl(png)); });
    return out;
  },
};

(window as unknown as { V: typeof api }).V = api;
