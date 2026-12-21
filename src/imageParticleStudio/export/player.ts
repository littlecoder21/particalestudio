/**
 * The standalone player: the same StudioRuntime the editor uses, wrapped in a small mount() API. It is bundled into every
 * exported page (see playerEntry.ts), so exports run the identical sampling, simulation and rendering code.
 */
import { normalizeProject, parseProject } from "../core/project";
import type { ImageProject } from "../core/types";
import { decodeAsset } from "../image/ImageLoader";
import { StudioRuntime } from "../runtime/StudioRuntime";
import { MainThreadSampler } from "../workers/SamplerBackend";
import { runChain } from "../workers/samplerCore";

export interface PlayerOptions {
  /** Project object or JSON text. Defaults to the project embedded in the page. */
  project?: ImageProject | string;
  /** Overrides the project's interaction.enabled. */
  interactive?: boolean;
  /** Overrides the project's timeline autoplay. */
  autoplay?: boolean;
  /** Highest device pixel ratio the canvas will use (default 2). */
  maxPixelRatio?: number;
  onReady?: () => void;
  onError?: (error: Error) => void;
  /** Keep the last frame readable (screenshots). Costs a little performance. */
  preserveDrawingBuffer?: boolean;
}

export interface PlayerHandle {
  readonly canvas: HTMLCanvasElement | null;
  /** The running engine; null when WebGL2 is unavailable and the static fallback is shown. */
  readonly runtime: StudioRuntime | null;
  readonly project: ImageProject;
  readonly ready: Promise<void>;
  /** True when WebGL2 was missing and a static Canvas2D rendering is shown. */
  readonly fallback: boolean;
  play(): void;
  pause(): void;
  /** Animates every layer's formation progress to `to` (0 = dispersed, 1 = formed) over `seconds`. */
  form(to: number, seconds?: number): void;
  destroy(): void;
}

let defaultProject: string | null = null;
/** Used by the exported script/module: the project baked into the file. */
export function setDefaultProject(json: string): void { defaultProject = json; }

function toProject(input: ImageProject | string | undefined): ImageProject {
  if (typeof input === "string") return parseProject(input);
  if (input) return normalizeProject(input);
  if (defaultProject !== null) return parseProject(defaultProject);
  const el = typeof document !== "undefined" ? document.getElementById("ips-project") : null;
  if (el?.textContent) return parseProject(el.textContent);
  throw new Error("Image Particles: no project was provided");
}

function containerSize(el: HTMLElement): { w: number; h: number } {
  const r = el.getBoundingClientRect();
  return { w: Math.max(2, Math.round(r.width) || 300), h: Math.max(2, Math.round(r.height) || 150) };
}

export function mount(container: HTMLElement, options: PlayerOptions = {}): PlayerHandle {
  const project = toProject(options.project);
  if (options.interactive === false) project.interaction.enabled = false;
  if (options.autoplay !== undefined) project.timeline.autoplay = options.autoplay;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = `display:block;width:100%;height:100%;touch-action:${project.interaction.enabled || project.mode === "3d" ? "none" : "auto"}`;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", project.name);
  if (getComputedStyle(container).position === "static") container.style.position = "relative";
  container.appendChild(canvas);

  let runtime: StudioRuntime | null = null;
  let fallback = false;
  let readyPromise: Promise<void>;
  const observers: { disconnect(): void }[] = [];
  let destroyed = false;

  const fail = (error: unknown) => options.onError?.(error instanceof Error ? error : new Error(String(error)));

  try {
    runtime = new StudioRuntime(canvas, project, { sampler: new MainThreadSampler(true), preserveDrawingBuffer: options.preserveDrawingBuffer });
  } catch {
    runtime = null;
    fallback = true;
  }

  if (runtime) {
    const rt = runtime;
    const dpr = () => Math.min(options.maxPixelRatio ?? 2, window.devicePixelRatio || 1);
    const fit = () => { const { w, h } = containerSize(container); rt.resize(w, h, dpr()); };
    fit();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(fit);
      ro.observe(container);
      observers.push(ro);
    } else {
      window.addEventListener("resize", fit);
      observers.push({ disconnect: () => window.removeEventListener("resize", fit) });
    }
    if (project.interaction.enabled || project.mode === "3d") rt.attachInput(canvas);
    // Only animate while visible.
    if (typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver((entries) => {
        for (const e of entries) { if (e.isIntersecting) rt.start(); else rt.stop(); }
      });
      io.observe(container);
      observers.push(io);
    }
    rt.start();
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    readyPromise = rt.whenReady().then(() => { if (!destroyed) options.onReady?.(); });
  } else {
    canvas.remove();
    readyPromise = drawFallback(container, project).then(() => { if (!destroyed) options.onReady?.(); }, (e) => { fail(e); });
  }

  return {
    get canvas() { return runtime ? canvas : null; },
    get runtime() { return runtime; },
    project,
    ready: readyPromise,
    fallback,
    play() { runtime?.playback.play(); },
    pause() { runtime?.playback.pause(); },
    form(to, seconds = 1.6) { runtime?.formTo(to, seconds); },
    destroy() {
      destroyed = true;
      for (const o of observers) o.disconnect();
      runtime?.dispose();
      runtime = null;
      canvas.remove();
    },
  };
}

/** Finds every [data-image-particles] element (or #ips) and mounts the embedded project into it. */
export function autoMount(): PlayerHandle[] {
  const hosts = Array.from(document.querySelectorAll<HTMLElement>("[data-image-particles]"));
  const single = document.getElementById("ips");
  if (single && !hosts.includes(single)) hosts.push(single);
  const handles = hosts.map((el) => {
    try {
      return mount(el);
    } catch (error) {
      console.error(error);
      return null;
    }
  }).filter((h): h is PlayerHandle => h !== null);
  (window as unknown as { __ipsPlayers?: PlayerHandle[] }).__ipsPlayers = handles;
  return handles;
}

/* ───────────────────────────── static fallback (no WebGL2) ───────────────────────────── */

async function drawFallback(container: HTMLElement, project: ImageProject): Promise<void> {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `${project.name} (static preview: this browser has no WebGL2)`);
  container.appendChild(canvas);
  const { w, h } = containerSize(container);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(dpr, dpr);
  if (project.background.mode !== "transparent") { ctx.fillStyle = project.background.color; ctx.fillRect(0, 0, w, h); }
  const pxPerUnit = h / 2.1;
  for (const layer of project.layers) {
    if (!layer.visible || layer.assets.length === 0) continue;
    const asset = project.assets.find((a) => a.id === layer.assets[0]);
    if (!asset) continue;
    const resolution = Math.min(layer.sampling.resolution, 640);
    const image = await decodeAsset(asset, resolution, "color");
    const depthImage = asset.depthUrl ? await decodeAsset(asset, resolution, "depth") : null;
    const result = await runChain({ images: [{ image, depthImage }], sampling: { ...layer.sampling, count: Math.min(layer.sampling.count, 60_000) }, depth: layer.depth, mapping: layer.morph.mapping }, true);
    const b = result.buffers[0];
    const t = layer.transform;
    const cos = Math.cos(t.rotation), sin = Math.sin(t.rotation);
    const dot = Math.max(0.8, pxPerUnit * Math.sqrt((4 * b.aspect) / b.count) * layer.appearance.size * 0.9);
    ctx.globalAlpha = Math.min(1, layer.opacity * layer.appearance.opacity);
    for (let i = 0; i < b.count; i++) {
      const x = (t.flipX ? -b.x[i] : b.x[i]) * t.scale, y = (t.flipY ? -b.y[i] : b.y[i]) * t.scale;
      const px = w / 2 + (x * cos - y * sin + t.x) * pxPerUnit, py = h / 2 - (x * sin + y * cos + t.y) * pxPerUnit;
      ctx.fillStyle = `rgb(${b.color[i * 4]},${b.color[i * 4 + 1]},${b.color[i * 4 + 2]})`;
      ctx.fillRect(px - dot / 2, py - dot / 2, dot, dot);
    }
  }
  ctx.globalAlpha = 1;
}
