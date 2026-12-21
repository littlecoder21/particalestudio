import { useState } from "react";
import { DEPTH_METHODS, IMPORTANCE_SOURCES, PLACEMENTS } from "../core/types";
import type { ShapeKind } from "../core/types";
import { hasDepthProvider } from "../image/DepthEstimator";
import { loadImageAsset, rasterizeShape, rasterizeText, SHAPE_KINDS } from "../image/ImageLoader";
import { moveAssetInLayer, removeAssetFromLayer, setDepthMap, setStudioMode } from "../state/operations";
import { setIn } from "../state/ProjectStore";
import { FileButton, LN, LP, LSelect, LToggle, Section, Segmented, Select, TextField, titleCase } from "./controls";
import { useStudio } from "./context";

export const BACKGROUND_MODES = [
  { value: "none", label: "Keep everything" },
  { value: "alpha", label: "Transparent pixels" },
  { value: "border", label: "Colour of the border" },
  { value: "dark", label: "Dark background" },
  { value: "light", label: "Light background" },
] as const;

const COUNT_STEPS = [25_000, 60_000, 120_000, 250_000, 500_000, 1_000_000];

export function SourceTab() {
  const { project, layer, store, importFiles, addAsset, setLayer, notify } = useStudio();
  const [text, setText] = useState("HELLO");
  const [shape, setShape] = useState<ShapeKind>("heart");
  if (!layer) return <p className="s3-hint">Import an image, paste one, drop it on the viewport or load the sample to start.</p>;
  const assets = layer.assets.map((id) => project.assets.find((a) => a.id === id)).filter((a): a is NonNullable<typeof a> => !!a);
  const multi = assets.length > 1;

  return (
    <>
      <Section title="Project">
        <TextField label="Name" value={project.name} onChange={(v) => store.setValue("name", v, "name")} />
        <Segmented value={project.mode} options={[{ value: "2d", label: "2D image" }, { value: "3d", label: "3D scene" }]} onChange={(m) => store.update((p) => setStudioMode(p, m))} />
        <p className="s3-hint">{project.mode === "2d" ? "2D keeps the picture flat and fills the viewport." : "3D enables depth, orbit camera, perspective and lighting. Drag with the camera tool, right button or Shift to orbit."}</p>
      </Section>

      <Section title={multi ? "Images (morph chain)" : "Image"} right={<span className="s3-method">{assets.length} / 32</span>}>
        <ul className="ips-assets">
          {assets.map((a, i) => (
            <li key={`${a.id}-${i}`}>
              <img src={a.dataUrl} alt="" />
              <div><b>{a.name}</b><small>{a.kind} · {a.width}×{a.height}{a.depthUrl ? " · depth map" : ""}</small></div>
              <span className="ips-asset-actions">
                <button type="button" className="s3-x" disabled={i === 0} onClick={() => store.update((p) => moveAssetInLayer(p, layer.id, i, -1))} aria-label="Move up" title="Move up">↑</button>
                <button type="button" className="s3-x" disabled={i === assets.length - 1} onClick={() => store.update((p) => moveAssetInLayer(p, layer.id, i, 1))} aria-label="Move down" title="Move down">↓</button>
                <FileButton label="⟳" className="s3-x" onFiles={(f) => void importFiles(f.slice(0, 1), "replace", i)} />
                <button type="button" className="s3-x" disabled={!multi} onClick={() => store.update((p) => removeAssetFromLayer(p, layer.id, i))} aria-label="Remove image" title="Remove from the chain">×</button>
              </span>
            </li>
          ))}
        </ul>
        <div className="ips-row">
          <FileButton label="＋ Image to morph into" onFiles={(f) => void importFiles(f, "chain")} multiple />
          <FileButton label="New layer from image" onFiles={(f) => void importFiles(f, "layer")} multiple />
        </div>
        <div className="ips-row">
          <input className="ips-input" value={text} maxLength={40} onChange={(e) => setText(e.target.value)} aria-label="Text to morph into" />
          <button type="button" className="s3-btn" disabled={!text.trim()} onClick={() => addAsset(rasterizeText(text.trim()), "chain")}>＋ Text</button>
        </div>
        <div className="ips-row">
          <Select value={shape} options={SHAPE_KINDS.map((s) => ({ value: s, label: titleCase(s) }))} onChange={setShape} />
          <button type="button" className="s3-btn" onClick={() => addAsset(rasterizeShape(shape), "chain")}>＋ Shape</button>
        </div>
        {multi && <LP path="morph.position" label="Morph position" hint="0 = first image, 1 = second image … animate it on the timeline" />}
        <p className="s3-hint">Several images on one layer become a morph chain: particles travel from one picture to the next. Drive “Morph position” by hand, by tweening, or on the timeline.</p>
      </Section>

      <Section title="Background removal">
        <LSelect path="sampling.background.mode" label="Remove" options={BACKGROUND_MODES.map((o) => ({ value: o.value, label: o.label }))} />
        <LN path="sampling.background.threshold" label="Tolerance" min={0} max={1} />
        <LN path="sampling.background.feather" label="Feather" min={0} max={1} />
        <LP path="sampling.alphaThreshold" />
        <LToggle path="sampling.invertBrightness" label="Invert brightness" />
      </Section>

      <Section title="Layer transform">
        <LP path="transform.x" /><LP path="transform.y" /><LP path="transform.z" /><LP path="transform.scale" /><LP path="transform.rotation" />
        <LToggle path="transform.flipX" label="Flip horizontally" /><LToggle path="transform.flipY" label="Flip vertically" />
        <LP path="opacity" />
        <TextField label="Layer name" value={layer.name} onChange={(v) => setLayer("name", v)} />
      </Section>

      <Section title="Depth map">
        <div className="ips-row">
          <FileButton label="Import depth map" onFiles={async (f) => {
            try {
              const asset = await loadImageAsset(f[0], "depth", 1024);
              const target = assets[0];
              if (!target) return;
              store.update((p) => setIn(setDepthMap(p, target.id, asset.dataUrl), `layers.${p.layers.findIndex((l) => l.id === layer.id)}.depth.method`, "depthmap"));
              notify("Depth map applied to the first image. White = near.", "ok");
            } catch (e) { notify(e instanceof Error ? e.message : "The depth map could not be loaded", "error"); }
          }} />
          <button type="button" className="s3-btn" disabled={!assets[0]?.depthUrl} onClick={() => assets[0] && store.update((p) => setDepthMap(p, assets[0].id, ""))}>Remove</button>
        </div>
        <p className="s3-hint">Grayscale image the same shape as the picture, white = near. It is used when Depth method is “Depth map”.</p>
      </Section>
    </>
  );
}

export function ConversionTab() {
  const { layer, setLayer } = useStudio();
  if (!layer) return <p className="s3-hint">Add an image first.</p>;
  const s = layer.sampling;
  const placementTotal = PLACEMENTS.reduce((n, k) => n + s.placement[k], 0);
  return (
    <>
      <Section title="Particles">
        <label className="s3-range">
          <span className="s3-row"><span>Particle count</span><output>{s.count.toLocaleString("en-US")}</output></span>
          <input type="range" min={0} max={1000} step={1} value={Math.round(Math.log(s.count / 500) / Math.log(4000) * 1000)}
            onChange={(e) => setLayer("sampling.count", Math.round(500 * Math.pow(4000, Number(e.target.value) / 1000) / 500) * 500)} />
        </label>
        <div className="s3-chips">
          {COUNT_STEPS.map((n) => (
            <button key={n} type="button" className={`ips-chip${s.count === n ? " on" : ""}`} onClick={() => setLayer("sampling.count", n)}>{n >= 1_000_000 ? `${n / 1_000_000}M` : `${n / 1000}k`}</button>
          ))}
        </div>
        <LP path="sampling.resolution" />
        <div className="ips-row">
          <label className="ips-seed"><span>Seed</span><input type="number" min={0} max={999999} value={s.seed} onChange={(e) => setLayer("sampling.seed", Math.max(0, Math.round(Number(e.target.value) || 0)))} /></label>
          <button type="button" className="s3-btn" onClick={() => setLayer("sampling.seed", Math.floor(Math.random() * 99999))}>🎲 New seed</button>
        </div>
        <p className="s3-hint">Any particle count is a prefix of an evenly spread sequence, so quality scaling never leaves holes. Up to 2 000 000 on capable GPUs; the Quality setting caps what is drawn.</p>
      </Section>

      <Section title="Placement (mixed in proportion)">
        {PLACEMENTS.map((k) => <LN key={k} path={`sampling.placement.${k}`} label={titleCase(k)} min={0} max={1} hint={`${Math.round((placementTotal > 0 ? s.placement[k] / placementTotal : 0) * 100)}% of particles`} />)}
        <LP path="sampling.spacing" /><LP path="sampling.randomness" />
      </Section>

      <Section title="Where particles gather">
        <LN path="sampling.importance.base" label="Uniform base" min={0} max={1} hint="Density everywhere, so flat areas are never empty" />
        {IMPORTANCE_SOURCES.map((k) => <LN key={k} path={`sampling.importance.${k}`} label={titleCase(k)} min={0} max={1.5} />)}
        <LP path="sampling.edgeDensity" /><LP path="sampling.detailPreservation" /><LP path="sampling.densityDistribution" />
      </Section>

      <Section title="Colour & size">
        <LP path="sampling.colorPreservation" /><LP path="sampling.brightnessSensitivity" /><LP path="sampling.contrastSensitivity" />
        <LP path="sampling.minSize" /><LP path="sampling.maxSize" /><LP path="sampling.regions" />
      </Section>

      <DepthSection />
    </>
  );
}

function DepthSection() {
  const { layer, project } = useStudio();
  if (!layer) return null;
  const method = layer.depth.method;
  const methodLabel: Record<string, string> = {
    flat: "Flat", depthmap: "Imported depth map", brightness: "From brightness", color: "From colour", noise: "Noise relief", auto: "Estimated (heuristic / AI)", volume: "Volumetric",
  };
  return (
    <Section title="Depth" right={<span className="s3-method">{project.mode === "3d" ? "3D scene" : "2D: depth is hidden"}</span>}>
      <LSelect path="depth.method" label="Method" options={DEPTH_METHODS.map((m) => ({ value: m, label: methodLabel[m] ?? titleCase(m) }))} />
      {method === "auto" && <p className="s3-hint">{hasDepthProvider() ? "An AI depth model is registered and is used." : "No AI depth model is registered, so a built-in estimate from focus, edges, luminance and position is used. It is an approximation, not true 3D reconstruction."}</p>}
      {method === "depthmap" && !layer.assets.length && <p className="s3-hint">Import a depth map in the Source tab.</p>}
      <LP path="depth.strength" /><LToggle path="depth.invert" label="Invert depth" /><LP path="depth.offset" />
      <LP path="depth.rangeMin" /><LP path="depth.rangeMax" /><LP path="depth.thickness" /><LP path="depth.falloff" /><LP path="depth.distortion" />
      <LP path="depth.smoothing" /><LP path="depth.noise" /><LP path="depth.noiseScale" /><LP path="depth.resolution" />
    </Section>
  );
}

