import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DragEvent, ReactNode } from "react";
import "../../studio3d/studio3d.css";
import "./imageStudio.css";
import { defaultProject } from "../core/defaults";
import { parseProject } from "../core/project";
import type { ImageAsset, ImageProject } from "../core/types";
import { downloadText } from "../export/capture";
import { safeFileName } from "../export/safeName";
import { makeDemoAsset } from "../image/demoImage";
import { loadImageAsset } from "../image/ImageLoader";
import { applyPreset } from "../presets/applyPreset";
import { BUILTIN_PRESETS } from "../presets/builtin";
import type { Preset } from "../presets/presetTypes";
import { applyQuality } from "../rendering/quality";
import { StudioRuntime } from "../runtime/StudioRuntime";
import { ProjectStore } from "../state/ProjectStore";
import { addAssetToLayer, addLayerWithAsset, replaceAsset, setParamByPath, setStudioMode } from "../state/operations";
import {
  addCustomPreset, AutoSaver, IndexedDbKV, loadCustomPresets, loadPrefs, loadSavedProject, saveCustomPresets, savePrefs,
} from "../state/persistence";
import type { StudioPrefs, SyncStorage } from "../state/persistence";
import { WorkerSampler } from "../workers/workerBackend";
import { AreaOverlay } from "./AreaOverlay";
import { FileButton, Segmented, Select } from "./controls";
import { StudioContext } from "./context";
import type { AreaTarget, StudioApi, ToastKind } from "./context";
import { ExportDialog } from "./ExportDialog";
import { Inspector } from "./Inspector";
import { LayersPanel } from "./LayersPanel";
import { PresetBrowser } from "./PresetBrowser";
import { TimelinePanel } from "./TimelinePanel";
import { EmptyState, Gizmos, Hud } from "./ViewportOverlays";
import { QUALITY_OPTIONS } from "./SceneTabs";

interface Props {
  /** True while this studio is the visible one; the render loop only runs then. */
  active: boolean;
  /** The mode tabs of the host app, shown at the left of the toolbar. */
  modeSwitch?: ReactNode;
}

interface Toast { id: number; text: string; kind: ToastKind }

const storage = (): SyncStorage | null => {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
};

function demoProject(): ImageProject {
  const base = addLayerWithAsset(defaultProject("2d"), makeDemoAsset());
  return applyPreset(base, BUILTIN_PRESETS[0].patch);
}

type MobilePanel = "inspector" | "layers" | "timeline";

export default function ImageParticleStudio({ active, modeSwitch }: Props) {
  const [store] = useState(() => new ProjectStore(defaultProject("2d")));
  const project = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const layer = project.layers.find((l) => l.id === project.activeLayer) ?? project.layers[0];

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const rtRef = useRef<StudioRuntime | null>(null);
  const saver = useRef<AutoSaver | null>(null);
  const [rtReady, setRtReady] = useState(false);
  const [booted, setBooted] = useState(false);
  const [glError, setGlError] = useState("");
  const [layerStates, setLayerStates] = useState<Map<string, { state: string; message?: string }>>(new Map());
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState("");
  const [prefs, setPrefsState] = useState<StudioPrefs>(() => loadPrefs(storage()));
  const [custom, setCustom] = useState<Preset[]>(() => loadCustomPresets(storage()));
  const [dialog, setDialog] = useState<"none" | "presets" | "export">("none");
  const [mobile, setMobile] = useState<MobilePanel>("inspector");
  const [dragging, setDragging] = useState(false);
  const [lastPreset, setLastPreset] = useState("");
  const [playing, setPlaying] = useState(false);
  const [areaEdit, setAreaEdit] = useState<AreaTarget | null>(null);
  const [areaBar, setAreaBar] = useState<HTMLDivElement | null>(null);

  const setPrefs = useCallback((patch: Partial<StudioPrefs>) => {
    setPrefsState((p) => { const next = { ...p, ...patch }; savePrefs(storage(), next); return next; });
  }, []);

  const notify = useCallback((text: string, kind: ToastKind = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3800);
  }, []);

  /* ───────────────────────────── boot: restore or create the sample ───────────────────────────── */

  useEffect(() => {
    let alive = true;
    const kv = new IndexedDbKV();
    saver.current = new AutoSaver(kv);
    void (async () => {
      const saved = await loadSavedProject(kv);
      if (!alive) return;
      store.reset(saved ?? demoProject());
      setBooted(true);
    })();
    const flush = () => { void saver.current?.flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      alive = false;
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      flush();
      saver.current?.dispose();
    };
  }, [store]);

  useEffect(() => { if (booted) saver.current?.schedule(project); }, [project, booted]);

  /* ───────────────────────────── runtime ───────────────────────────── */

  useEffect(() => {
    if (!active || rtRef.current || !canvasRef.current) return;
    let rt: StudioRuntime;
    try {
      rt = new StudioRuntime(canvasRef.current, store.project, { sampler: new WorkerSampler(), debounceMs: 240 });
    } catch (e) {
      setGlError(e instanceof Error ? e.message : "WebGL2 is not available");
      return;
    }
    rtRef.current = rt;
    rt.onLayerState = (id, state, message) => setLayerStates((prev) => new Map(prev).set(id, { state, message }));
    rt.onCommitCamera = (camera) => store.update((p) => ({ ...p, camera }), { key: "camera-gesture" });
    rt.onCommitValue = (path, value) => {
      store.update((p) => setParamByPath(p, path, value), { history: false });
      rt.setProject(store.project);
      rt.mixer.release(path);
    };
    rt.renderer.onContextLost = () => setGlError("The graphics context was lost. Reload the page to continue.");
    if (canvasRef.current) rt.attachInput(canvasRef.current);
    setRtReady(true);
  }, [active, store]);

  useEffect(() => () => { rtRef.current?.dispose(); rtRef.current = null; }, []);

  // keep the engine in sync with the project
  useEffect(() => { rtRef.current?.setProject(project); }, [project, rtReady]);
  useEffect(() => { if (rtRef.current) rtRef.current.tool = prefs.tool; }, [prefs.tool, rtReady]);

  // run only while visible
  useEffect(() => {
    const rt = rtRef.current;
    if (!rt) return;
    if (active) { rt.start(); fit(); } else rt.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, rtReady]);

  const fit = useCallback(() => {
    const el = viewRef.current, rt = rtRef.current;
    if (!el || !rt) return;
    const w = el.clientWidth, h = el.clientHeight;
    if (w > 1 && h > 1) rt.resize(w, h, Math.min(2, window.devicePixelRatio || 1));
  }, []);

  useEffect(() => {
    const el = viewRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, rtReady]);

  useEffect(() => {
    const id = setInterval(() => setPlaying(rtRef.current?.playback.playing ?? false), 250);
    return () => clearInterval(id);
  }, []);

  /* ───────────────────────────── editing API ───────────────────────────── */

  const addAsset = useCallback((asset: ImageAsset, target: "layer" | "chain" | "replace", index?: number) => {
    store.update((p) => {
      if (target === "layer" || p.layers.length === 0) {
        const next = addLayerWithAsset(p, asset);
        return p.layers.length === 0 ? applyPreset(next, BUILTIN_PRESETS[0].patch) : next;
      }
      return target === "chain" ? addAssetToLayer(p, p.activeLayer, asset) : replaceAsset(p, p.activeLayer, index ?? 0, asset);
    });
  }, [store]);

  const importFiles = useCallback(async (files: File[], target: "layer" | "chain" | "replace", index?: number) => {
    setBusy("Reading image…");
    try {
      let n = 0;
      for (const file of files) {
        if (!file.type.startsWith("image/")) { notify(`“${file.name}” is not an image.`, "error"); continue; }
        const asset = await loadImageAsset(file, file.name);
        addAsset(asset, target, target === "replace" ? index : undefined);
        n++;
        if (target === "replace") break;
      }
      if (n > 0) notify(n === 1 ? "Image added." : `${n} images added.`, "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "The image could not be loaded.", "error");
    } finally {
      setBusy("");
    }
  }, [addAsset, notify]);

  const api = useMemo<StudioApi>(() => ({
    store, project, layer, runtime: () => rtRef.current, prefs, setPrefs,
    setLayer: (rel, value) => { if (layer) store.setLayerValue(layer.id, rel, value); },
    setGlobal: (path, value) => store.setValue(path, value),
    notify, addAsset, importFiles, layerStates, busy, areaEdit, setAreaEdit,
  }), [store, project, layer, prefs, setPrefs, notify, addAsset, importFiles, layerStates, busy, areaEdit]);

  /* ───────────────────────────── paste, drop, keyboard ───────────────────────────── */

  useEffect(() => {
    if (!active) return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); void importFiles(files, "layer"); }
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "TEXTAREA" || t.tagName === "SELECT" || (t.tagName === "INPUT" && !["range", "checkbox", "color"].includes((t as HTMLInputElement).type)));
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); if (e.shiftKey) store.redo(); else store.undo(); }
      else if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); store.redo(); }
      else if (e.code === "Space" && !typing && t?.tagName !== "BUTTON") {
        e.preventDefault();
        const pb = rtRef.current?.playback;
        if (pb) { if (pb.playing) pb.pause(); else pb.play(); }
      }
    };
    window.addEventListener("paste", onPaste);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("keydown", onKey); };
  }, [active, importFiles, store]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    if (files.length) void importFiles(files, "layer");
  };

  /* ───────────────────────────── presets ───────────────────────────── */

  const applyPresetTo = (preset: Preset) => {
    store.update((p) => applyPreset(p, preset.patch));
    const rt = rtRef.current;
    if (rt) {
      rt.playback.seek(0);
      if (store.project.timeline.autoplay) rt.playback.play(); else rt.playback.pause();
    }
    setLastPreset(preset.id);
    notify(`Preset “${preset.name}” applied to ${layer?.name ?? "the layer"}.`, "ok");
  };

  const saveCustom = (name: string) => {
    const next = addCustomPreset(custom, store.project, name);
    setCustom(next);
    if (!saveCustomPresets(storage(), next)) notify("Saved for this session only: browser storage is unavailable.", "info");
    else notify("Preset saved.", "ok");
  };

  const deleteCustom = (id: string) => {
    const next = custom.filter((p) => p.id !== id);
    setCustom(next);
    saveCustomPresets(storage(), next);
  };

  /* ───────────────────────────── project file ───────────────────────────── */

  const openProject = async (files: File[]) => {
    try {
      store.reset(parseProject(await files[0].text()));
      notify("Project opened.", "ok");
    } catch (e) {
      notify(e instanceof Error ? e.message : "That file could not be opened.", "error");
    }
  };

  const sampling = [...layerStates.values()].some((s) => s.state === "sampling");
  const rt = rtRef.current;

  return (
    <StudioContext.Provider value={api}>
      <div className={`s3d ips${mobile ? ` mp-${mobile}` : ""}${prefs.timelineOpen ? "" : " no-timeline"}`} data-active={active}>
        <header className="s3-top ips-top">
          <div className="s3-brand"><b>Image Particle Studio</b><span>image → particles</span></div>
          {modeSwitch}
          <div className="ips-top-tools">
            <button type="button" className="s3-btn" onClick={() => store.undo()} disabled={!store.canUndo} title="Undo (Ctrl/⌘ Z)" aria-label="Undo">↶</button>
            <button type="button" className="s3-btn" onClick={() => store.redo()} disabled={!store.canRedo} title="Redo (Ctrl/⌘ Shift Z)" aria-label="Redo">↷</button>
            <Segmented value={project.mode} options={[{ value: "2d", label: "2D" }, { value: "3d", label: "3D" }]} onChange={(m) => store.update((p) => setStudioMode(p, m))} />
            <button type="button" className="s3-btn" onClick={() => rt?.formTo(1, 2.2)} disabled={!layer}>Assemble</button>
            <button type="button" className="s3-btn" onClick={() => rt?.formTo(0, 2.2)} disabled={!layer}>Disassemble</button>
            <button type="button" className={`s3-btn${playing ? " on" : ""}`} onClick={() => { const pb = rt?.playback; if (pb) { if (pb.playing) pb.pause(); else pb.play(); setPlaying(pb.playing); } }} aria-pressed={playing} title="Play / pause the timeline (Space)">{playing ? "⏸" : "▶"}</button>
            <Segmented value={prefs.tool} options={[{ value: "interact", label: "Touch" }, { value: "camera", label: "Camera" }]} onChange={(tool) => setPrefs({ tool })} />
            <Select value={project.render.quality} options={QUALITY_OPTIONS} onChange={(q) => store.update((p) => ({ ...p, render: applyQuality(p.render, q) }))} hint="Render quality" />
            <button type="button" className="s3-btn" onClick={() => rt?.bake()} title="Snap every particle to its place (clears simulation drift)">Reset</button>
          </div>
          <div className="s3-top-actions">
            <details className="ips-menu">
              <summary className="s3-btn">Project ▾</summary>
              <div>
                <button type="button" onClick={() => { if (window.confirm("Start a new empty project? The current one is replaced (it stays in this browser's undo history until you reload).")) store.reset(defaultProject("2d")); }}>New</button>
                <FileButton label="Open…" accept="application/json,.json" className="ips-menuitem" onFiles={(f) => void openProject(f)} />
                <button type="button" onClick={() => downloadText(JSON.stringify(project), safeFileName(project.name, "json"), "application/json")}>Save as file</button>
                <button type="button" onClick={() => setPrefs({ showHud: !prefs.showHud })}>{prefs.showHud ? "Hide" : "Show"} read-outs</button>
                <button type="button" onClick={() => setPrefs({ showGizmos: !prefs.showGizmos })}>{prefs.showGizmos ? "Hide" : "Show"} force handles</button>
                <button type="button" onClick={() => setPrefs({ timelineOpen: !prefs.timelineOpen })}>{prefs.timelineOpen ? "Hide" : "Show"} timeline</button>
              </div>
            </details>
            <button type="button" className="s3-btn" onClick={() => setDialog("presets")} disabled={!layer}>✦ Presets</button>
            <button type="button" className="s3-btn on" onClick={() => setDialog("export")} disabled={!layer}>Export</button>
          </div>
        </header>

        <div className="ips-main">
          <LayersPanel />
          <section className="ips-center">
            <div ref={setAreaBar} />
            <div ref={viewRef} className={`ips-view${dragging ? " drop" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
              <canvas ref={canvasRef} className="ips-canvas" style={{ touchAction: "none" }} aria-label="Particle viewport" />
              <Gizmos />
              <Hud />
              <AreaOverlay barHost={areaBar} />
              <EmptyState onSample={() => addAsset(makeDemoAsset(), "layer")} />
              {(sampling || busy) && <div className="ips-chip-busy" role="status">{busy || "Sampling image…"}</div>}
              {glError && <div className="ips-glerror" role="alert"><b>Can't start the particle engine</b><p>{glError}</p><p>Image Particle Studio needs a browser with WebGL2 (Chrome, Edge, Firefox, Safari 15+). Check that hardware acceleration is enabled.</p></div>}
              {dragging && <div className="ips-dropmsg">Drop to add as a new layer</div>}
            </div>
            {prefs.timelineOpen && <TimelinePanel />}
          </section>
          <Inspector />
        </div>

        <nav className="ips-mobile-nav" aria-label="Panels">
          {(["layers", "inspector", "timeline"] as const).map((m) => (
            <button key={m} type="button" className={mobile === m ? "on" : ""} onClick={() => { setMobile(m); if (m === "timeline" && !prefs.timelineOpen) setPrefs({ timelineOpen: true }); }}>{m === "layers" ? "Layers" : m === "inspector" ? "Properties" : "Timeline"}</button>
          ))}
        </nav>

        <div className="ips-toasts" aria-live="polite">
          {toasts.map((t) => <div key={t.id} className={`ips-toast ${t.kind}`}>{t.text}</div>)}
        </div>

        {dialog === "presets" && (
          <PresetBrowser custom={custom} activeId={lastPreset} disabled={!layer} onApply={applyPresetTo} onSave={saveCustom} onDelete={deleteCustom} onClose={() => setDialog("none")} />
        )}
        {dialog === "export" && <ExportDialog onClose={() => setDialog("none")} />}
      </div>
    </StudioContext.Provider>
  );
}
