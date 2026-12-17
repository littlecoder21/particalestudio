import { useMemo, useRef, useState } from "react";
import "./render.css";
import type { Project3D } from "../types";
import { Range, Section, Select, Toggle } from "../controls3d";
import { AP_SLOTS, packAppearance } from "../appearance/uniforms";
import { CAPABILITIES, ENGINE_SUMMARY, compatibility } from "./capabilities";
import { MIN_PARTICLES, countToSlider, sliderToCount, type CanvasEngineSettings, type RenderEngine, type RenderSettings, type WebGLEngineSettings } from "./settings";
import { DEFAULT_BENCH, runBenchmark, type BenchRow } from "./benchmark";
import type { RenderEngineState } from "./useRenderEngine";

/** Particle count on a logarithmic scale, so 100 … 400,000 are all easy to reach (the old slider started at 2,000). */
export function ParticleCountRange({ count, max, onChange, hint }: { count: number; max: number; onChange: (v: number) => void; hint?: string }) {
  return <Range label="Particle count" value={countToSlider(count, max)} min={0} max={1000} step={1} fmt={() => count.toLocaleString()} onChange={(v) => onChange(sliderToCount(v, max))} hint={hint ?? `${MIN_PARTICLES.toLocaleString()} – ${max.toLocaleString()}`} />;
}

export interface RendererPanelProps {
  project: Project3D; settings: RenderSettings; state: RenderEngineState;
  onSettings: (next: RenderSettings) => void;
  onEngine: (e: RenderEngine) => void;
}

const fmt1 = (v: number) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));

export function RendererPanel({ project, settings, state, onSettings, onEngine }: RendererPanelProps) {
  const engine = state.engine;
  const ap = useMemo(() => packAppearance(project.look.appearance, new Float32Array(AP_SLOTS * 4)), [project.look.appearance]);
  const items = compatibility(engine, { project, ap, settings: { roll: settings.canvas.roll, rollSpeed: settings.canvas.rollSpeed } });
  const setCanvas = (patch: Partial<CanvasEngineSettings>) => onSettings({ ...settings, canvas: { ...settings.canvas, ...patch } });
  const setGL = (patch: Partial<WebGLEngineSettings>) => onSettings({ ...settings, webgl: { ...settings.webgl, ...patch } });
  const summary = ENGINE_SUMMARY[engine];

  return (
    <>
      <Section title="Renderer" right={<small className="s3-method">{summary.title}</small>}>
        <ul className="s3-points">{summary.lines.map((l) => <li key={l}>{l}</li>)}</ul>
        {state.fallbackReason && <p className="s3-warn">{state.fallbackReason}. Using 2D Canvas instead.</p>}
        {items.length > 0 ? (
          <>
            <p className="s3-hint">Used in this project but {engine === "canvas" ? "reduced or not drawn by 2D Canvas" : "not applied by WebGL"}. Nothing is deleted: every setting is kept and appears when the right engine is active.</p>
            <ul className="s3-compat">
              {items.map((i) => (
                <li key={i.id}><b>{i.label}</b><span className={`tag ${i.support}`}>{i.support === "none" ? "not drawn" : "reduced"}</span>{i.why && <div>{i.why}</div>}</li>
              ))}
            </ul>
            <div className="s3-actions">
              <button type="button" className="s3-btn" onClick={() => onEngine(engine === "canvas" ? "webgl" : "canvas")}>{engine === "canvas" ? "Switch to WebGL" : "Switch to 2D Canvas"}</button>
            </div>
          </>
        ) : <p className="s3-hint">Everything this project uses is fully supported by {summary.title}.</p>}
        <details>
          <summary className="s3-hint">What each engine supports</summary>
          <ul className="s3-compat">
            {CAPABILITIES.filter((c) => c.canvas !== "full" || c.webgl !== "full").map((c) => (
              <li key={c.id}><b>{c.label}</b><div>2D Canvas: {c.canvas} · WebGL: {c.webgl}{c.why ? ` — ${c.why}` : ""}</div></li>
            ))}
          </ul>
        </details>
      </Section>

      <Section title={engine === "canvas" ? "2D Canvas settings" : "WebGL settings"}>
        {engine === "canvas" ? (
          <>
            <Select label="Particle sprite" value={settings.canvas.sprite} options={[{ value: "auto", label: "Follow Look → Shape" }, { value: "soft", label: "Soft glow" }, { value: "disc", label: "Hard disc" }, { value: "square", label: "Square (fastest)" }]} onChange={(v) => setCanvas({ sprite: v })} />
            <Select label="Depth ordering" value={settings.canvas.depthSort} options={[{ value: "auto", label: "Auto (sorted for alpha blend)" }, { value: "off", label: "Off (fastest)" }, { value: "on", label: "Always sort" }]} onChange={(v) => setCanvas({ depthSort: v })} hint="Far-to-near painting in depth slices. Additive glow does not need it." />
            <Range label="Max particles drawn" value={settings.canvas.maxDrawn} min={0} max={Math.max(1000, Math.min(project.count, 60000))} step={50} fmt={(v) => (v === 0 ? "All" : v.toLocaleString())} onChange={(v) => setCanvas({ maxDrawn: v })} hint="0 draws every particle. A limit draws a fair subsample." />
            <Select label="Pixel ratio cap" value={String(settings.canvas.dprCap)} options={[{ value: "0", label: "Auto" }, { value: "1", label: "1×" }, { value: "1.5", label: "1.5×" }, { value: "2", label: "2×" }]} onChange={(v) => setCanvas({ dprCap: Number(v) })} />
            <Range label="Roll (°)" value={settings.canvas.roll} min={-180} max={180} step={1} onChange={(v) => setCanvas({ roll: v })} hint="Rotation about the view axis. Orbit gives X and Y; roll gives Z." />
            <Range label="Auto-roll (°/s)" value={settings.canvas.rollSpeed} min={-90} max={90} step={1} onChange={(v) => setCanvas({ rollSpeed: v })} />
          </>
        ) : (
          <>
            <Select label="Resolution scale" value={String(settings.webgl.resolutionScale)} options={[{ value: "0", label: "Auto" }, { value: "1", label: "100%" }, { value: "0.85", label: "85%" }, { value: "0.7", label: "70%" }, { value: "0.55", label: "55%" }, { value: "0.4", label: "40%" }]} onChange={(v) => setGL({ resolutionScale: Number(v) })} hint="Fixed render resolution. Auto lets the quality controller adapt it." />
            <Select label="Pixel ratio cap" value={String(settings.webgl.dprCap)} options={[{ value: "0", label: "Auto" }, { value: "1", label: "1×" }, { value: "1.5", label: "1.5×" }, { value: "2", label: "2×" }, { value: "3", label: "3×" }]} onChange={(v) => setGL({ dprCap: Number(v) })} />
            <Select label="Bloom quality" value={settings.webgl.bloom} options={[{ value: "auto", label: "Auto" }, { value: "off", label: "Off" }, { value: "low", label: "Low (3 levels)" }, { value: "high", label: "High (5 levels)" }]} onChange={(v) => setGL({ bloom: v })} />
            <Select label="Simulation quality" value={settings.webgl.simulation} options={[{ value: "auto", label: "Auto" }, { value: "fast", label: "Fast" }, { value: "accurate", label: "Accurate" }]} onChange={(v) => setGL({ simulation: v })} hint="Substeps and neighbour sampling for the CPU simulation." />
          </>
        )}
        <p className="s3-hint">Anything left on Auto is managed by the quality selector in the header. A value you set here stays fixed.</p>
      </Section>

      <BenchmarkSection project={project} />
    </>
  );
}

function BenchmarkSection({ project }: { project: Project3D }) {
  const [rows, setRows] = useState<BenchRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [label, setLabel] = useState("");
  const [pct, setPct] = useState(0);
  const [dpr2, setDpr2] = useState(false);
  const cancel = useRef(false);
  const run = async () => {
    cancel.current = false; setBusy(true); setRows([]);
    try {
      const out = await runBenchmark(project, { ...DEFAULT_BENCH, dprs: dpr2 ? [1, 2] : [1], cancelled: () => cancel.current, onProgress: (d, t, l) => { setPct(Math.round((d / Math.max(1, t)) * 100)); setLabel(l); } });
      setRows(out);
    } finally { setBusy(false); }
  };
  const copy = () => void navigator.clipboard?.writeText(JSON.stringify({ userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, dpr: window.devicePixelRatio, size: [DEFAULT_BENCH.width, DEFAULT_BENCH.height], rows }, null, 2));
  return (
    <Section title="Benchmark">
      <p className="s3-hint">Times a sphere formation with the current Look on off-screen canvases: 2D Canvas, WebGL and the original WebGL path (optimisations off). Every number is measured on this device. Per-frame time includes waiting for the GPU to finish.</p>
      <Toggle label="Also test at 2× pixel ratio" value={dpr2} onChange={setDpr2} />
      <div className="s3-actions">
        <button type="button" className="s3-btn" disabled={busy} onClick={() => void run()}>{busy ? "Running…" : "Run benchmark"}</button>
        {busy && <button type="button" className="s3-btn" onClick={() => { cancel.current = true; }}>Stop</button>}
        {rows.length > 0 && <button type="button" className="s3-btn" onClick={copy}>Copy JSON</button>}
      </div>
      {busy && <><div className="s3-bench-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div><p className="s3-hint">{label}</p></>}
      {rows.length > 0 && (
        <div className="s3-bench-wrap">
          <table className="s3-bench">
            <thead><tr><th>Engine</th><th>Scene</th><th>Particles</th><th>DPR</th><th>Init ms</th><th>Mean ms</th><th>p95 ms</th><th>±ms</th><th>FPS</th><th>Heap MB</th></tr></thead>
            <tbody>
              {rows.map((r, i) => r.ok
                ? <tr key={i}><td>{r.engine}</td><td>{r.scenario}</td><td>{r.count.toLocaleString()}</td><td>{r.dpr}×</td><td>{fmt1(r.initMs)}</td><td>{fmt1(r.meanMs)}</td><td>{fmt1(r.p95Ms)}</td><td>{fmt1(r.stdMs)}</td><td>{r.fps.toFixed(0)}</td><td>{r.heapMB ?? "–"}</td></tr>
                : <tr key={i}><td>{r.engine}</td><td>{r.scenario}</td><td>{r.count.toLocaleString()}</td><td>{r.dpr}×</td><td colSpan={6}>{r.note ?? "failed"}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
