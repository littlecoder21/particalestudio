import { useEffect, useMemo, useRef, useState } from "react";
import "../../render/render.css";
import type { CameraSettings, Project3D } from "../../types";
import { Range, Section, Select, Toggle } from "../../controls3d";
import { DEFAULT_LITE2D, buildLite2D, buildLite2DZip, type Lite2DOptions, type Lite2DPackage, type Lite2DSource } from "./lite2dExport";

export interface Lite2DExportProps {
  project: Project3D;
  /** Same capture the other exporters use (source particles + current camera). */
  capture: () => { source: Lite2DSource; camera: CameraSettings } | null;
  notify: (message: string) => void;
}

const kb = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(2)} MB` : `${(b / 1024).toFixed(1)} KB`);
function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type })), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function gzipSize(text: string): Promise<number | null> {
  try { if (typeof CompressionStream === "undefined") return null; const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip")); return (await new Response(s).arrayBuffer()).byteLength; } catch { return null; }
}

/** Lightweight website export: the Canvas 2D engine as a dependency-free component. Sits beside the Three.js export. */
export function Lite2DExport({ project, capture, notify }: Lite2DExportProps) {
  const [opt, setOpt] = useState<Lite2DOptions>({ ...DEFAULT_LITE2D, transparent: project.look.transparent });
  const [pkg, setPkg] = useState<Lite2DPackage | null>(null);
  const [gz, setGz] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(false);
  const set = (patch: Partial<Lite2DOptions>) => setOpt((o) => ({ ...o, ...patch }));
  // The parent passes a new closure on every render; keep the latest in a ref so the size preview is rebuilt only when
  // the project or an option changes, and downloads always capture the CURRENT frame.
  const captureRef = useRef(capture); captureRef.current = capture;
  const buildNow = (): Lite2DPackage | null => { const c = captureRef.current(); return c ? buildLite2D(project, c.source, c.camera, opt) : null; };

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const built = buildNow(); if (!built) { setPkg(null); setError("The studio has no particles to capture yet."); return; }
        setPkg(built); setError("");
        void Promise.all(built.files.filter((f) => /\.(js|css|html)$/.test(f.path)).map((f) => gzipSize(f.content))).then((r) => setGz(r.every((v) => v !== null) ? (r as number[]).reduce((s, v) => s + v, 0) : null));
      } catch (e) { setPkg(null); setError(e instanceof Error ? e.message : String(e)); }
    }, 350);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, opt]);

  const previewUrl = useMemo(() => (preview && pkg ? URL.createObjectURL(new Blob([pkg.singleHtml], { type: "text/html" })) : ""), [preview, pkg]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const slug = (project.name || "particles").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "particles";
  const max = Math.max(100, project.count);

  return (
    <Section title="Lightweight Canvas 2D export" right={<small className="s3-method">no Three.js</small>}>
      <p className="s3-hint">A dependency-free component for hero sections and small objects: HTML, CSS and JavaScript, no WebGL and no network requests. For huge counts and the full Appearance engine use the WebGL export below.</p>
      <Range label="Max particles" value={opt.maxParticles} min={0} max={Math.min(max, 20000)} step={50} fmt={(v) => (v === 0 ? `All (${project.count.toLocaleString()})` : v.toLocaleString())} onChange={(v) => set({ maxParticles: v })} hint="A limit exports a fair subsample." />
      <Toggle label="Animation (breathing, auto-rotate)" value={opt.animation} onChange={(v) => set({ animation: v })} />
      <Toggle label="Auto-rotate" value={opt.autoRotate} onChange={(v) => set({ autoRotate: v })} />
      <Toggle label="Mouse and touch interaction" value={opt.interaction} onChange={(v) => set({ interaction: v })} />
      <Toggle label="Click / tap pulse" value={opt.pulse} onChange={(v) => set({ pulse: v })} />
      <Select label="Zoom" value={opt.zoom} options={[{ value: "off", label: "Off" }, { value: "modifier", label: "Ctrl / ⌘ + wheel, pinch" }, { value: "always", label: "Wheel always zooms" }]} onChange={(v) => set({ zoom: v })} />
      <Select label="Touch" value={opt.touch} options={[{ value: "scroll", label: "Page scrolls vertically" }, { value: "capture", label: "Scene captures touch" }]} onChange={(v) => set({ touch: v })} />
      <Toggle label="Transparent background" value={opt.transparent} onChange={(v) => set({ transparent: v })} />
      <Select label="Pixel ratio cap" value={String(opt.dprCap)} options={[{ value: "1", label: "1×" }, { value: "1.5", label: "1.5×" }, { value: "2", label: "2×" }]} onChange={(v) => set({ dprCap: Number(v) })} />
      {error && <p className="s3-warn">{error}</p>}
      {pkg && (
        <>
          <dl className="s3-stats">
            <dt>Particles</dt><dd>{pkg.particles.toLocaleString()} ({pkg.sizes.perParticle.toFixed(0)} B each)</dd>
            <dt>Engine</dt><dd>{kb(pkg.sizes.engine)}</dd>
            <dt>Scene data</dt><dd>{kb(pkg.sizes.data)}</dd>
            <dt>Total</dt><dd>{kb(pkg.sizes.total)}{gz !== null ? ` · ${kb(gz)} gzip` : ""}</dd>
          </dl>
          {pkg.notes.map((n) => <p key={n} className="s3-hint">{n}</p>)}
          <div className="s3-actions">
            <button type="button" className="s3-btn" onClick={() => { const fresh = buildNow() ?? pkg; download(`${slug}-canvas.zip`, buildLite2DZip(fresh, `${slug}-canvas`), "application/zip"); notify("Canvas 2D export downloaded."); }}>Download ZIP</button>
            <button type="button" className="s3-btn" onClick={() => { const fresh = buildNow() ?? pkg; download(`${slug}-canvas.html`, fresh.singleHtml, "text/html"); notify("Single-file HTML downloaded."); }}>Single HTML</button>
            <button type="button" className="s3-btn" onClick={() => setPreview((v) => !v)}>{preview ? "Hide preview" : "Preview"}</button>
          </div>
          {preview && previewUrl && <iframe title="Canvas 2D export preview" src={previewUrl} sandbox="allow-scripts" style={{ width: "100%", height: 260, border: "1px solid rgba(255,255,255,.12)", borderRadius: 8, marginTop: 8, background: "transparent" }} />}
        </>
      )}
    </Section>
  );
}
