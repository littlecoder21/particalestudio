import { useState } from "react";
import { EASING_NAMES } from "../animation/easing";
import { COLOR_MODES, DEFORMER_TYPES, FORMATION_MODES, MORPH_MAPPINGS, MORPH_PATHS, SCATTER_SHAPES, SHAPES, STAGGER_BY } from "../core/types";
import type { DeformerType } from "../core/types";
import { blobToDataUrl } from "../image/ImageLoader";
import { addDeformer, moveDeformer, removeDeformer } from "../state/operations";
import { setIn } from "../state/ProjectStore";
import {
  Collapsible, DefSlider, FileButton, LColor, LN, LP, LSelect, LVec3, PaletteEditor, Section, Select, Toggle, titleCase,
} from "./controls";
import { deformerControls } from "./deformerControls";
import { useStudio } from "./context";

export function AppearanceTab() {
  const { layer, setLayer, notify } = useStudio();
  if (!layer) return <p className="s3-hint">Add an image first.</p>;
  const a = layer.appearance;
  return (
    <>
      <Section title="Particle shape">
        <LSelect path="appearance.shape" label="Shape" options={SHAPES.map((s) => ({ value: s, label: s === "dust" ? "Dust (soft, irregular)" : s === "procedural" ? "Procedural grain" : s === "custom" ? "Custom image" : titleCase(s) }))} />
        {a.shape === "custom" && (
          <div className="ips-row">
            <FileButton label={a.customShapeUrl ? "Change glyph" : "Upload glyph"} onFiles={async (f) => {
              try { setLayer("appearance.customShapeUrl", await blobToDataUrl(f[0])); } catch { notify("The glyph could not be read", "error"); }
            }} />
            <button type="button" className="s3-btn" disabled={!a.customShapeUrl} onClick={() => setLayer("appearance.customShapeUrl", "")}>Clear</button>
          </div>
        )}
        <LP path="appearance.size" /><LP path="appearance.sizeVariation" /><LP path="appearance.minPx" /><LP path="appearance.maxPx" />
        <LP path="appearance.aspect" /><LP path="appearance.rotation" /><LP path="appearance.spin" /><LP path="appearance.opacity" />
        <LP path="appearance.softness" /><LP path="appearance.sharpness" />
      </Section>

      <Section title="Colour">
        <LSelect path="appearance.colorMode" label="Mode" options={COLOR_MODES.map((m) => ({ value: m, label: titleCase(m) }))} />
        {(a.colorMode === "palette" || a.colorMode === "gradient" || a.colorMode === "brightness" || a.colorMode === "depth" || a.colorMode === "position" || a.colorMode === "random") && (
          <PaletteEditor palette={a.palette} onChange={(p) => setLayer("appearance.palette", p)} />
        )}
        {a.colorMode === "mono" && <LColor path="appearance.mono" label="Colour" />}
        {a.colorMode === "quantize" && <LP path="appearance.quantizeLevels" />}
        {a.colorMode !== "original" && <LP path="appearance.colorBlend" hint="How much of the new colouring replaces the photo's own colours" />}
        <LP path="appearance.colorVariation" />
        <LP path="appearance.brightness" /><LP path="appearance.contrast" /><LP path="appearance.saturation" /><LP path="appearance.hueShift" />
        <LP path="appearance.colorAnimSpeed" /><LP path="appearance.colorAnimAmount" />
      </Section>

      <Section title="Glow & blending">
        <LSelect path="appearance.blend" label="Blend" options={[{ value: "alpha", label: "Normal" }, { value: "additive", label: "Additive (light)" }]} />
        <LP path="appearance.glow" /><LP path="appearance.glowRadius" /><LP path="appearance.motionBlur" />
      </Section>

      <Section title="Micro-motion">
        <LP path="motion.amount" /><LP path="motion.speed" /><LP path="motion.scale" />
        <LP path="motion.floating" /><LP path="motion.oscillation" /><LP path="motion.drift" /><LP path="motion.random" />
        <LP path="motion.noise" /><LP path="motion.depthMovement" /><LP path="motion.breathing" />
      </Section>
    </>
  );
}

export function FormationTab() {
  const { layer, runtime } = useStudio();
  if (!layer) return <p className="s3-hint">Add an image first.</p>;
  const f = layer.formation;
  const chain = layer.assets.length > 1;
  const rt = runtime();
  return (
    <>
      <Section title="Assemble / disassemble">
        <div className="ips-row">
          <button type="button" className="s3-btn" onClick={() => rt?.formTo(1, 2.2)}>▲ Assemble</button>
          <button type="button" className="s3-btn" onClick={() => rt?.formTo(0, 2.2)}>▼ Disassemble</button>
        </div>
        <LSelect path="formation.mode" label="Style" options={FORMATION_MODES.map((m) => ({ value: m, label: titleCase(m) }))} />
        <LP path="formation.progress" />
        <LSelect path="formation.easing" label="Easing" options={EASING_NAMES.map((e) => ({ value: e, label: titleCase(e) }))} />
        <LP path="formation.stagger" />
        <LSelect path="formation.staggerBy" label="Stagger order" options={STAGGER_BY.map((m) => ({ value: m, label: m === "luma" ? "Brightness" : titleCase(m) }))} />
      </Section>

      <Section title="Dispersed state">
        <LSelect path="formation.scatterShape" label="Scatter volume" options={SCATTER_SHAPES.map((m) => ({ value: m, label: titleCase(m) }))} />
        <LP path="formation.strength" /><LP path="formation.randomness" />
        {(f.mode === "directional" || f.mode === "dissolve" || f.mode === "flow") && <LVec3 path="formation.direction" label="Direction" range={1} />}
        {(f.mode === "spiral" || f.mode === "flow") && <LP path="formation.turns" label={f.mode === "flow" ? "Flow waves" : undefined} />}
        <LVec3 path="formation.start" label="Start offset" range={1} />
        {f.staggerBy === "group" && <LN path="formation.groupCount" label="Group count" min={1} max={12} step={1} />}
        <LP path="formation.fade" />
      </Section>

      <Section title="Spring">
        <LP path="formation.stiffness" hint="How hard particles are pulled to their place. 0 = free floating" />
        <LP path="formation.damping" />
      </Section>

      <Section title="Morph">
        {chain ? (
          <>
            <LSelect path="morph.mapping" label="Particle mapping" options={MORPH_MAPPINGS.map((m) => ({ value: m, label: m === "spatial" ? "Spatial (smooth transport)" : m === "feature" ? "Feature (edges to edges)" : titleCase(m) }))} />
            <LSelect path="morph.path" label="Travel path" options={MORPH_PATHS.map((m) => ({ value: m, label: titleCase(m) }))} />
            <LP path="morph.artistic" /><LP path="morph.colorFollow" />
            <div className="ips-row">
              <button type="button" className="s3-btn" disabled={layer.morph.position <= 0} onClick={() => rt?.morphTo(layer.id, Math.max(0, Math.round(layer.morph.position) - 1), 2.2)}>◀ Previous</button>
              <button type="button" className="s3-btn" disabled={layer.morph.position >= layer.assets.length - 1} onClick={() => rt?.morphTo(layer.id, Math.min(layer.assets.length - 1, Math.round(layer.morph.position) + 1), 2.2)}>Next ▶</button>
            </div>
            <p className="s3-hint">Changing “Particle mapping” re-pairs the particles (the layer is sampled again). Position {layer.morph.position.toFixed(2)} of {layer.assets.length - 1}.</p>
          </>
        ) : (
          <p className="s3-hint">Add another image, a shape or text in the Source tab to morph between them.</p>
        )}
      </Section>
    </>
  );
}

export function DeformationTab() {
  const { layer, store } = useStudio();
  const [type, setType] = useState<DeformerType>("waveH");
  if (!layer) return <p className="s3-hint">Add an image first.</p>;
  const enabled = layer.deformers.filter((d) => d.enabled).length;
  return (
    <>
      <Section title="Add deformer" right={<span className="s3-method">{enabled} / 8 active</span>}>
        <div className="ips-row">
          <Select value={type} options={DEFORMER_GROUPS.flatMap((g) => g.types.map((t) => ({ value: t, label: `${g.name} · ${DEFORMER_LABELS[t] ?? titleCase(t)}` })))} onChange={setType} />
          <button type="button" className="s3-btn" onClick={() => store.update((p) => addDeformer(p, layer.id, type))}>＋ Add</button>
        </div>
        <p className="s3-hint">Deformers stack from top to bottom and run on the GPU every frame, so they animate for free. Up to 8 can be active at once.</p>
      </Section>
      {layer.deformers.length === 0 && <p className="s3-hint">No deformers yet. Add a wave, twist, noise or vortex above.</p>}
      {layer.deformers.map((d, i) => (
        <Collapsible key={d.id} open={i === layer.deformers.length - 1} title={<><b>{DEFORMER_LABELS[d.type] ?? titleCase(d.type)}</b> <small>{d.enabled ? "" : "(off)"}</small></>}
          right={
            <span className="ips-asset-actions" onClick={(e) => e.preventDefault()}>
              <button type="button" className="s3-x" disabled={i === 0} onClick={() => store.update((p) => moveDeformer(p, layer.id, d.id, -1))} aria-label="Move up">↑</button>
              <button type="button" className="s3-x" disabled={i === layer.deformers.length - 1} onClick={() => store.update((p) => moveDeformer(p, layer.id, d.id, 1))} aria-label="Move down">↓</button>
              <button type="button" className="s3-x" onClick={() => store.update((p) => removeDeformer(p, layer.id, d.id))} aria-label="Delete deformer">×</button>
            </span>
          }>
          <Toggle label="Enabled" value={d.enabled} onChange={(v) => store.updateLayer(layer.id, (l) => setIn(l, `deformers.${i}.enabled`, v))} />
          <Select label="Type" value={d.type} options={DEFORMER_TYPES.map((t) => ({ value: t, label: DEFORMER_LABELS[t] ?? titleCase(t) }))} onChange={(v) => store.updateLayer(layer.id, (l) => setIn(l, `deformers.${i}.type`, v))} />
          {deformerControls(d.type).keys.map((k) => <DefSlider key={k} layerId={layer.id} index={i} deformer={d} path={k} />)}
          {deformerControls(d.type).direction && (["direction.0", "direction.1", "direction.2"] as const).map((k, n) => <DefSlider key={k} layerId={layer.id} index={i} deformer={d} path={k} label={`${d.type === "xyz" ? "Axis weight" : "Direction"} ${"XYZ"[n]}`} />)}
          {deformerControls(d.type).centre && (["offset.0", "offset.1", "offset.2"] as const).map((k, n) => <DefSlider key={k} layerId={layer.id} index={i} deformer={d} path={k} label={`Centre ${"XYZ"[n]}`} />)}
        </Collapsible>
      ))}
    </>
  );
}

export const DEFORMER_LABELS: Record<string, string> = {
  waveH: "Horizontal wave", waveV: "Vertical wave", waveCircular: "Circular wave", radial: "Radial wave", ripple: "Ripple", twist: "Twist", pinch: "Pinch", expand: "Expand",
  compress: "Compress", bend: "Bend", curve: "Curve", noise: "Noise", turbulence: "Turbulence", directional: "Directional push", local: "Local bulge", flow: "Flow field",
  xyz: "XYZ offset", wave3d: "3D wave", twist3d: "3D twist", bend3d: "3D bend", fold: "Fold", expand3d: "3D expand", compress3d: "3D compress", radial3d: "3D radial",
  spherical: "Spherical", vortex: "Vortex", noise3d: "3D noise", volumetric: "Volumetric", force3d: "3D force", multipoint: "Multi-point",
};

export const DEFORMER_GROUPS: { name: string; types: DeformerType[] }[] = [
  { name: "2D", types: ["waveH", "waveV", "waveCircular", "radial", "ripple", "twist", "pinch", "expand", "compress", "bend", "curve", "noise", "turbulence", "directional", "local", "flow"] },
  { name: "3D", types: ["xyz", "wave3d", "twist3d", "bend3d", "fold", "expand3d", "compress3d", "radial3d", "spherical", "vortex", "noise3d", "volumetric", "force3d", "multipoint"] },
];

