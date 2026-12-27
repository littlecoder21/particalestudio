import { useEffect, useMemo, useRef, useState } from "react";
import { buildZip } from "../../studio3d/export/zip";
import { downloadBlob, downloadText, MAX_EXPORT_SIDE, pickVideoType, renderSequence, renderStill } from "../export/capture";
import { canEncodeFrames, exportVideo, isMobileDevice } from "../export/video";
import type { VideoProgress, VideoResult } from "../export/video";
import { fitVideoSize, videoBitrate } from "../export/videoPlan";
import type { VideoDetail, VideoQuality } from "../export/videoPlan";
import {
  buildClassicJs, buildModuleJs, buildStandaloneHtml, DEFAULT_EXPORT, estimateStandaloneBytes, prepareExportProject, readmeFor,
} from "../export/payload";
import type { ExportOptions } from "../export/payload";
import { buildLeanExport } from "../export/lean";
import { safeFileName } from "../export/safeName";
import { exportAnimation } from "../state/operations";
import { StudioRuntime } from "../runtime/StudioRuntime";
import { MainThreadSampler } from "../workers/SamplerBackend";
import { Range, Section, Segmented, Select, TextField, Toggle } from "./controls";
import { useStudio } from "./context";
import type { ImageProject } from "../core/types";

type Format = "lean" | "html" | "zip" | "js" | "module" | "project" | "png" | "sequence" | "video" | "animation";

const FORMATS: { id: Format; title: string; note: string; group: "web" | "file" | "media" }[] = [
  { id: "lean", title: "Lean embed (ZIP)", note: "HTML, CSS, JS for one layer. Transparent, no interaction.", group: "web" },
  { id: "html", title: "Standalone HTML", note: "One self-contained page. Opens by double-click, no server.", group: "web" },
  { id: "zip", title: "Website package (ZIP)", note: "index.html + script + module + project.json + README.", group: "web" },
  { id: "js", title: "JavaScript (script tag)", note: "image-particles.js: embed in any page with a <div data-image-particles>.", group: "web" },
  { id: "module", title: "JavaScript (ES module)", note: "image-particles.mjs: import and call mount(element).", group: "web" },
  { id: "project", title: "Project (JSON)", note: "Everything, to re-open and keep editing in the studio.", group: "file" },
  { id: "animation", title: "Animation (JSON)", note: "The timeline only.", group: "file" },
  { id: "png", title: "Still image (PNG)", note: "Any resolution up to 8192 px, optional transparent background.", group: "media" },
  { id: "sequence", title: "PNG sequence (ZIP)", note: "Every frame as a PNG, for video editors. Heavy for phones.", group: "media" },
  { id: "video", title: "Video (MP4)", note: "Rendered frame by frame, smooth on phones too.", group: "media" },
];

const SIZES: { label: string; w: number; h: number }[] = [
  { label: "1280 × 720", w: 1280, h: 720 }, { label: "1920 × 1080", w: 1920, h: 1080 }, { label: "3840 × 2160", w: 3840, h: 2160 },
  { label: "1080 × 1080", w: 1080, h: 1080 }, { label: "1080 × 1920", w: 1080, h: 1920 }, { label: "720 × 1280", w: 720, h: 1280 },
];

const kb = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} kB`);

/** The viewport's shape at export resolution: longest side 1920 and, on phones (whose encoders stop at 1080p), shortest 1080. */
const viewportSize = (aspect: number): { w: number; h: number } => {
  const long = aspect >= 1 ? aspect : 1 / aspect;
  const short = isMobileDevice() ? Math.min(1080, 1920 / long) : 1920 / long;
  const fitted = aspect >= 1 ? fitVideoSize(short * long, short) : fitVideoSize(short, short * long);
  return { w: fitted.width, h: fitted.height };
};

const videoLabel = (p: VideoProgress): string => {
  const retry = p.attempt > 1 ? "Retrying with safer settings · " : "";
  if (p.stage === "preparing") return `${retry}Preparing particles`;
  if (p.stage === "saving") return `${retry}Saving video`;
  if (p.stage === "recording") return "Recording";
  return `${retry}Rendering frames${p.secondsLeft === null ? "" : ` (about ${p.secondsLeft < 90 ? `${p.secondsLeft} s` : `${Math.ceil(p.secondsLeft / 60)} min`} left)`}`;
};

interface FinishedVideo { result: VideoResult; url: string; file: File }

const withExportFraming = (project: ImageProject, zoom: number, rotationDegrees: number): ImageProject => {
  const next = structuredClone(project);
  const rotation = rotationDegrees * Math.PI / 180;
  next.camera = { ...next.camera, distance: Math.max(0.1, next.camera.distance / zoom) };
  next.layers = next.layers.map((layer) => ({
    ...layer,
    transform: { ...layer.transform, rotation: layer.transform.rotation + rotation },
  }));
  return next;
};

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const { project, runtime, notify } = useStudio();
  const [format, setFormat] = useState<Format>("html");
  const [opts, setOpts] = useState<ExportOptions>({ ...DEFAULT_EXPORT, title: project.name, autoplay: "project" });
  const [size, setSize] = useState({ w: 1920, h: 1080 });
  const [fps, setFps] = useState(30);
  const [seconds, setSeconds] = useState(Math.min(30, project.timeline.duration));
  const [exportZoom, setExportZoom] = useState(1);
  const [exportRotation, setExportRotation] = useState(0);
  const [quality, setQuality] = useState<VideoQuality>("high");
  const [detail, setDetail] = useState<VideoDetail>("auto");
  const [video, setVideo] = useState<FinishedVideo | null>(null);
  const [runtimeJs, setRuntimeJs] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const previewCanvas = useRef<HTMLCanvasElement>(null);
  const previewRuntime = useRef<StudioRuntime | null>(null);

  useEffect(() => {
    let alive = true;
    import("virtual:image-studio-runtime").then((m) => { if (alive) setRuntimeJs(m.default); }, () => { if (alive) setError("The player runtime could not be loaded, so web exports are unavailable."); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const canvas = runtime()?.canvas;
    if (canvas && canvas.clientWidth > 0 && canvas.clientHeight > 0) {
      setSize(viewportSize(canvas.clientWidth / canvas.clientHeight));
    }
    // Once per opening: `runtime` is a new function whenever the studio re-renders, which must not undo the chosen size.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The editor behind the dialog stops drawing, so the preview and the export get the whole GPU.
  useEffect(() => {
    const editor = runtime();
    const wasRunning = editor?.running ?? false;
    editor?.stop();
    return () => { if (wasRunning) editor?.start(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => { const url = video?.url; return () => { if (url) URL.revokeObjectURL(url); }; }, [video]);

  const prepared = useMemo(() => prepareExportProject(project, opts), [project, opts]);
  const particles = prepared.layers.reduce((n, l) => n + l.sampling.count, 0);
  const sizeEstimate = runtimeJs ? estimateStandaloneBytes(prepared, runtimeJs.length) : 0;
  const busy = progress !== null;
  const media = format === "png" || format === "sequence" || format === "video";
  const web = format === "html" || format === "zip" || format === "js" || format === "module";
  const frames = Math.round(seconds * fps);
  const frameEncoder = canEncodeFrames();
  const canVideo = frameEncoder || pickVideoType() !== null;
  const videoSize = fitVideoSize(size.w, size.h);
  const videoBytes = (videoBitrate(videoSize.width, videoSize.height, fps, quality) * seconds) / 8;
  const showPreview = media && !busy && !video;
  const framedProject = useMemo(() => withExportFraming(project, exportZoom, exportRotation), [project, exportZoom, exportRotation]);

  useEffect(() => {
    if (!showPreview || !previewCanvas.current) return;
    const rt = new StudioRuntime(previewCanvas.current, framedProject, { sampler: new MainThreadSampler(true), preserveDrawingBuffer: true });
    previewRuntime.current = rt;
    rt.resize(640, 360, 1);
    rt.start();
    void rt.whenReady();
    return () => {
      rt.dispose();
      if (previewRuntime.current === rt) previewRuntime.current = null;
    };
    // The preview is released while exporting (and recreated afterwards) to leave its GPU memory to the export.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPreview]);

  useEffect(() => {
    previewRuntime.current?.setProject(framedProject);
  }, [framedProject]);

  const run = async () => {
    setError("");
    setVideo(null);
    const title = opts.title.trim() || project.name;
    const controller = new AbortController();
    abort.current = controller;
    try {
      if (web && !runtimeJs) throw new Error("The player runtime is still loading. Try again in a moment.");
      switch (format) {
        case "lean": {
          setProgress({ done: 0, total: 1, label: "Baking particles" });
          const zip = await buildZip(await buildLeanExport(prepared, title));
          downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), safeFileName(`${title} lean`, "zip"));
          break;
        }
        case "html":
          downloadText(buildStandaloneHtml(prepared, runtimeJs ?? "", title), safeFileName(title, "html"), "text/html");
          break;
        case "js":
          downloadText(buildClassicJs(prepared, runtimeJs ?? ""), safeFileName(`${title} player`, "js"), "text/javascript");
          break;
        case "module":
          downloadText(buildModuleJs(prepared, runtimeJs ?? ""), safeFileName(`${title} player`, "mjs"), "text/javascript");
          break;
        case "zip": {
          setProgress({ done: 0, total: 1, label: "Packing" });
          const zip = await buildZip([
            { path: "index.html", data: buildStandaloneHtml(prepared, runtimeJs ?? "", title) },
            { path: "image-particles.js", data: buildClassicJs(prepared, runtimeJs ?? "") },
            { path: "image-particles.mjs", data: buildModuleJs(prepared, runtimeJs ?? "") },
            { path: "project.json", data: JSON.stringify(prepared, null, 1) },
            { path: "README.txt", data: readmeFor(title, particles) },
          ]);
          downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), safeFileName(`${title} website`, "zip"));
          break;
        }
        case "project":
          downloadText(JSON.stringify(project), safeFileName(project.name, "json"), "application/json");
          break;
        case "animation":
          downloadText(exportAnimation(project), safeFileName(`${project.name} animation`, "json"), "application/json");
          break;
        case "png": {
          setProgress({ done: 0, total: 1, label: "Rendering" });
          const rt = runtime();
          const blob = await renderStill(prepareExportProject(framedProject, { ...opts, countScale: 1 }), { width: size.w, height: size.h, transparent: opts.transparent, time: rt?.playback.position ?? 0, clock: rt?.clock ?? 0 });
          downloadBlob(blob, safeFileName(title, "png"));
          break;
        }
        case "sequence": {
          const entries: { path: string; data: Uint8Array }[] = [];
          const exp = prepareExportProject(framedProject, { ...opts, countScale: 1 });
          await renderSequence(exp, { width: size.w, height: size.h, transparent: opts.transparent, fps, duration: seconds, signal: controller.signal, onProgress: (done, total) => setProgress({ done, total, label: "Rendering frames" }) }, async (i, png) => {
            entries.push({ path: `frame_${String(i + 1).padStart(4, "0")}.png`, data: new Uint8Array(await png.arrayBuffer()) });
          });
          setProgress({ done: 1, total: 1, label: "Packing" });
          const zip = await buildZip(entries, { compress: false });
          downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), safeFileName(`${title} frames`, "zip"));
          break;
        }
        case "video": {
          setProgress({ done: 0, total: 1, label: "Preparing particles" });
          const exp = prepareExportProject(framedProject, { ...opts, countScale: 1, transparent: false });
          const result = await exportVideo(exp, {
            width: size.w, height: size.h, fps, duration: seconds, quality, detail, signal: controller.signal,
            onProgress: (p) => setProgress({ done: p.done, total: p.total, label: videoLabel(p) }),
          });
          const name = safeFileName(title, result.extension);
          const file = new File([result.blob], name, { type: result.blob.type });
          setVideo({ result, file, url: URL.createObjectURL(result.blob) });
          // Phones often ignore a download that does not follow a tap, so there the Save and Share buttons do it.
          if (!isMobileDevice()) downloadBlob(result.blob, name);
          notify(isMobileDevice() ? "Video ready. Tap Save video below." : "Video ready. Check your downloads.", "ok");
          return;
        }
      }
      notify("Export ready. Check your downloads.", "ok");
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") notify("Export cancelled.", "info");
      else setError(e instanceof Error ? e.message : "The export failed.");
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };

  const share = async (file: File) => {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) setError("Sharing failed. Use Save instead.");
    }
  };
  const canShare = !!video && typeof navigator.canShare === "function" && navigator.canShare({ files: [video.file] });

  const set = <K extends keyof ExportOptions>(k: K, v: ExportOptions[K]) => setOpts((o) => ({ ...o, [k]: v }));

  return (
    <div className="ips-modal" role="dialog" aria-modal="true" aria-label="Export" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="ips-modal-card">
        <header><h2>Export</h2><button type="button" className="s3-x" onClick={onClose} disabled={busy} aria-label="Close">×</button></header>
        <div className="ips-export">
          <div className="ips-formats" role="radiogroup" aria-label="Export format">
            {FORMATS.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className={`s3-fmt-card${format === f.id ? " on" : ""}`} onClick={() => { setFormat(f.id); setVideo(null); setError(""); }} disabled={busy}>
                <b>{f.title}</b><small>{f.note}</small>
              </button>
            ))}
          </div>

          <div className="ips-export-opts">
            {(web || media) && <TextField label="Title / file name" value={opts.title} onChange={(v) => set("title", v)} />}
            {web && (
              <Section title="Web options">
                <Range label="Particle count" value={opts.countScale} min={0.1} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}% · ${Math.round(particles).toLocaleString("en-US")}`} onChange={(v) => set("countScale", v)} hint="Lighter pages for phones" />
                <Select label="Quality" value={opts.quality} options={[{ value: "project", label: "As in the project" }, { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "ultra", label: "Ultra" }]} onChange={(v) => set("quality", v)} />
                <Select label="Timeline" value={opts.autoplay} options={[{ value: "project", label: "As in the project" }, { value: "on", label: "Autoplay" }, { value: "off", label: "Start paused" }]} onChange={(v) => set("autoplay", v)} />
                <Toggle label="Mouse / touch interaction" value={opts.interactive} onChange={(v) => set("interactive", v)} />
                <Toggle label="Transparent background" value={opts.transparent} onChange={(v) => set("transparent", v)} hint="Lets the page behind the canvas show through" />
                <p className="s3-hint">{runtimeJs ? `About ${kb(sizeEstimate)} (${prepared.assets.length} image${prepared.assets.length === 1 ? "" : "s"}). The page re-creates the particles from the image, so files stay small.` : "Loading the player…"}</p>
              </Section>
            )}
            {media && (
              <Section title="Output size">
                <div className="ips-export-preview">
                  {showPreview && <canvas ref={previewCanvas} aria-label="Export preview" />}
                  <div className="ips-export-framing">
                    <Range label="Export zoom" value={exportZoom} min={0.25} max={4} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={setExportZoom} />
                    <Range label="Export rotation" value={exportRotation} min={-180} max={180} step={1} fmt={(v) => `${Math.round(v)}°`} onChange={setExportRotation} />
                    <button type="button" className="s3-btn" onClick={() => { setExportZoom(1); setExportRotation(0); }}>Reset framing</button>
                  </div>
                </div>
                <Select value={`${size.w}x${size.h}`} options={[...SIZES.map((s) => ({ value: `${s.w}x${s.h}`, label: s.label })), ...(SIZES.some((s) => s.w === size.w && s.h === size.h) ? [] : [{ value: `${size.w}x${size.h}`, label: `${size.w} × ${size.h} (viewport)` }])]}
                  onChange={(v) => { const [w, h] = v.split("x").map(Number); setSize({ w, h }); }} />
                <div className="ips-row">
                  <label className="ips-inline"><span>Width</span><input type="number" min={16} max={MAX_EXPORT_SIDE} value={size.w} onChange={(e) => setSize((s) => ({ ...s, w: Math.max(16, Math.min(MAX_EXPORT_SIDE, Number(e.target.value) || 16)) }))} /></label>
                  <label className="ips-inline"><span>Height</span><input type="number" min={16} max={MAX_EXPORT_SIDE} value={size.h} onChange={(e) => setSize((s) => ({ ...s, h: Math.max(16, Math.min(MAX_EXPORT_SIDE, Number(e.target.value) || 16)) }))} /></label>
                </div>
                {format !== "video" && <Toggle label="Transparent background" value={opts.transparent} onChange={(v) => set("transparent", v)} />}
                {(format === "sequence" || format === "video") && (
                  <>
                    <Segmented value={String(fps)} options={[{ value: "24", label: "24 fps" }, { value: "30", label: "30 fps" }, { value: "60", label: "60 fps" }]} onChange={(v) => setFps(Number(v))} />
                    <Range label="Length (s)" value={seconds} min={0.5} max={format === "video" ? 100 : 20} step={0.5} onChange={setSeconds} />
                    {format === "video" ? (
                      <>
                        <Select label="Video quality" value={quality} options={[{ value: "standard", label: "Standard (smaller file)" }, { value: "high", label: "High" }, { value: "max", label: "Maximum (largest file)" }]} onChange={(v) => setQuality(v as VideoQuality)} />
                        <Select label="Particle detail" value={detail} options={[{ value: "auto", label: "Auto (fewer on phones)" }, { value: "full", label: "All particles" }, { value: "light", label: "Light (fastest)" }]} onChange={(v) => setDetail(v as VideoDetail)} />
                        <p className="s3-hint">
                          {!canVideo ? "This browser cannot make video; use the PNG sequence."
                            : frameEncoder ? `${frames} frames at ${videoSize.width} × ${videoSize.height}, about ${kb(videoBytes)}. Frames are rendered one at a time: a slow phone takes longer, but the video stays smooth. Keep this screen open.`
                              : `This browser records in real time (about ${Math.round(seconds)} s), so a slow device may stutter. Update the browser for frame-by-frame export.`}
                          {canVideo && isMobileDevice() && videoBytes > 150_000_000 ? " This is very large for a phone; shorten the clip or lower the quality." : ""}
                        </p>
                      </>
                    ) : <p className="s3-hint">{frames} frames. Frames are rendered one by one with a fixed time step, so the result is identical on every computer.</p>}
                  </>
                )}
                {format === "png" && <p className="s3-hint">Renders the current frame (playhead and view) with the full particle count. Very large sizes need a capable GPU.</p>}
              </Section>
            )}
            {format === "project" && <p className="s3-hint">The full project, including source images, so it re-opens exactly as it is now (Project ▸ Open).</p>}
            {format === "animation" && <p className="s3-hint">Only the timeline, to import into another project that has the same layers.</p>}
          </div>
        </div>

        {video && (
          <div className="ips-result">
            <video src={video.url} controls playsInline muted loop preload="metadata" aria-label="Exported video" />
            <p className="s3-hint">{video.result.width} × {video.result.height} · {video.result.fps} fps · {video.result.extension.toUpperCase()} · {kb(video.result.blob.size)}{video.result.notes.map((n) => <span key={n}><br />{n}</span>)}</p>
            <div className="ips-result-actions">
              <button type="button" className="s3-btn on" onClick={() => downloadBlob(video.result.blob, video.file.name)}>Save video</button>
              {canShare && <button type="button" className="s3-btn" onClick={() => void share(video.file)}>Share</button>}
              <button type="button" className="s3-btn" onClick={() => setVideo(null)}>Discard</button>
            </div>
          </div>
        )}
        {error && <p className="ips-error" role="alert">{error}</p>}
        {progress && (
          <div className="ips-progress" role="status">
            <span>{progress.label}… {progress.total > 1 ? `${progress.done} / ${progress.total}` : ""}</span>
            <progress value={progress.done} max={Math.max(1, progress.total)} />
          </div>
        )}
        <footer>
          {busy && <button type="button" className="s3-btn danger" onClick={() => abort.current?.abort()}>Cancel</button>}
          <button type="button" className="s3-btn" onClick={onClose} disabled={busy}>Close</button>
          <button type="button" className="s3-btn on" onClick={() => void run()} disabled={busy || (web && !runtimeJs) || (format === "video" && !canVideo)}>{busy ? "Working…" : "Export"}</button>
        </footer>
      </div>
    </div>
  );
}
