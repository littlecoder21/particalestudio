/** "Appear" tab of the 3D studio: particle styles, structure recipes, scene looks and every appearance control. */
import type { ReactNode } from "react";
import type { Look } from "../types";
import { Range, Section, Segmented, Select, Toggle } from "../controls3d";
import {
  COLOR_RESPONSES, CORE_PROFILES, DEFAULT_APPEARANCE_3D, DISTRIBUTIONS, FORM_ALIGNS, GLOW_FALLOFFS, INTERIOR_PATTERNS,
  PARTICLE_FORMS, PARTICLE_STYLES, QUALITY_LEVELS, RAMP_MODES, REVEAL_MODES, WAVE_MODES, defaultAppearance3D, patchAppearance3D,
  type Appearance3D, type Appearance3DPatch,
} from "./types";
import { appearanceLooks3D, appearancePresets3D, structurePresets3D, type AppearanceLook3D, type AppearancePreset3D } from "./presets";
import "./appearance3d.css";

export interface Appearance3DPanelProps {
  look: Look;
  /** Receives the complete next appearance object (store it at `look.appearance`). */
  onAppearance: (next: Appearance3D) => void;
  /** Applies a scene look: switch the formation, merge the look patch and the appearance. */
  onScene: (scene: AppearanceLook3D) => void;
}

const options = <T extends string>(list: readonly T[]) => list.map((value) => ({ value, label: value }));
const pct = (v: number) => `${Math.round(v * 100)}%`;
const deg = (v: number) => `${Math.round(v)}°`;
const secs = (v: number) => `${v.toFixed(1)} s`;

function Group({ title, children, open = false, hint }: { title: string; children: ReactNode; open?: boolean; hint?: string }) {
  return (
    <details className="ap3-group" open={open}>
      <summary title={hint}>{title}</summary>
      <div className="ap3-body">{children}</div>
    </details>
  );
}

function Tiles({ items, onPick }: { items: { name: string; tag: string; swatch: [string, string] }[]; onPick: (index: number) => void }) {
  return (
    <div className="ap3-tiles">
      {items.map((item, index) => (
        <button key={item.name} type="button" className="ap3-tile" title={item.tag} onClick={() => onPick(index)}>
          <i style={{ background: `linear-gradient(135deg, ${item.swatch[0]}, ${item.swatch[1]})` }} aria-hidden="true" />
          <b>{item.name}</b>
          <small>{item.tag}</small>
        </button>
      ))}
    </div>
  );
}

/** A colour that can be switched off ("" = automatic). */
function ColorOpt({ label, value, fallback, onChange, autoLabel = "Auto" }: { label: string; value: string; fallback: string; onChange: (v: string) => void; autoLabel?: string }) {
  return (
    <div className="ap3-color">
      <span>{label}</span>
      <label className="ap3-auto"><input type="checkbox" checked={value === ""} onChange={(e) => onChange(e.target.checked ? "" : fallback)} />{autoLabel}</label>
      <input type="color" value={value || fallback} disabled={value === ""} onChange={(e) => onChange(e.target.value)} aria-label={label} />
    </div>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="ap3-color">
      <span>{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
    </div>
  );
}

function StopsEditor({ stops, onChange }: { stops: string[]; onChange: (next: string[]) => void }) {
  const css = `linear-gradient(90deg, ${stops.join(", ")})`;
  return (
    <div className="ap3-stops">
      <div className="ap3-stopbar" style={{ background: css }} />
      <div className="ap3-stoprow">
        {stops.map((color, i) => (
          <span key={i} className="ap3-stop">
            <input type="color" value={color} onChange={(e) => onChange(stops.map((c, k) => (k === i ? e.target.value : c)))} aria-label={`Ramp colour ${i + 1}`} />
            <button type="button" className="s3-x" disabled={stops.length <= 2} onClick={() => onChange(stops.filter((_, k) => k !== i))} aria-label="Remove colour">×</button>
          </span>
        ))}
        <button type="button" className="s3-btn" disabled={stops.length >= 6} onClick={() => onChange([...stops, stops[stops.length - 1] ?? "#ffffff"])}>+ Colour</button>
      </div>
    </div>
  );
}

export function Appearance3DPanel({ look, onAppearance, onScene }: Appearance3DPanelProps) {
  const ap = look.appearance ?? DEFAULT_APPEARANCE_3D;
  const patch = (p: Appearance3DPatch) => onAppearance(patchAppearance3D(ap, p));
  const st = ap.structure, form = ap.form, glow = ap.glow;
  const applyPreset = (preset: AppearancePreset3D) => onAppearance(patchAppearance3D({ ...defaultAppearance3D(), enabled: true }, { ...preset.patch, enabled: true }));
  const edit = !ap.enabled ? "ap3-off" : "";

  return (
    <div className="ap3">
      <Section title="Particle appearance" right={<button type="button" className="s3-btn" onClick={() => onAppearance(defaultAppearance3D())}>Reset</button>}>
        <Toggle label="Appearance engine" value={ap.enabled} onChange={(v) => patch({ enabled: v })} hint="Off = the original particle rendering, unchanged." />
        <p className="s3-note">Controls how every particle is drawn: crisp cores, glow, depth, glints, strands and petals, edge light and colour ramps. It never moves particles, so it works on any shape and in every export.</p>
        {!ap.enabled && <p className="s3-note">Switch the engine on, or pick a style below.</p>}
      </Section>

      <Section title="Particle styles"><Tiles items={appearancePresets3D} onPick={(i) => applyPreset(appearancePresets3D[i])} /></Section>
      <Section title="Structure recipes"><Tiles items={structurePresets3D} onPick={(i) => applyPreset(structurePresets3D[i])} /></Section>
      <Section title="Scene looks"><Tiles items={appearanceLooks3D} onPick={(i) => onScene(appearanceLooks3D[i])} /></Section>

      <div className={edit}>
        <Group title="Style" open>
          <Select label="Particle style" value={ap.style} options={options(PARTICLE_STYLES)} onChange={(v) => patch({ style: v })} />
          <Segmented value={ap.quality} options={options(QUALITY_LEVELS)} onChange={(v) => patch({ quality: v })} />
          <Range label="Seed" value={ap.seed} min={0} max={999} step={1} onChange={(v) => patch({ seed: v })} hint="Changes which particles are large, bright or glowing." />
        </Group>

        <Group title="Core particle">
          <Select label="Core profile" value={ap.core.profile} options={options(CORE_PROFILES)} onChange={(v) => patch({ core: { profile: v } })} />
          <Range label="Size" value={ap.core.size} min={0.2} max={3} step={0.01} onChange={(v) => patch({ core: { size: v } })} />
          <Range label="Size variation" value={ap.core.sizeVariation} min={0} max={1} step={0.01} onChange={(v) => patch({ core: { sizeVariation: v } })} fmt={pct} />
          <Range label="Brightness" value={ap.core.brightness} min={0} max={2} step={0.01} onChange={(v) => patch({ core: { brightness: v } })} />
          <Range label="Opacity" value={ap.core.opacity} min={0} max={1} step={0.01} onChange={(v) => patch({ core: { opacity: v } })} fmt={pct} />
          <Range label="Sharpness" value={ap.core.sharpness} min={0} max={1} step={0.01} onChange={(v) => patch({ core: { sharpness: v } })} fmt={pct} hint="1 = crisp disc, 0 = soft point." />
          <Range label="Brightness variation" value={ap.core.brightnessVariation} min={0} max={1} step={0.01} onChange={(v) => patch({ core: { brightnessVariation: v } })} fmt={pct} />
          <Range label="Opacity variation" value={ap.core.opacityVariation} min={0} max={1} step={0.01} onChange={(v) => patch({ core: { opacityVariation: v } })} fmt={pct} />
          <Range label="Micro scale" value={ap.core.microScale} min={0.3} max={1.5} step={0.01} onChange={(v) => patch({ core: { microScale: v } })} hint="Brightness of particles smaller than one pixel." />
        </Group>

        <Group title="Population">
          <Select label="Distribution" value={ap.distribution} options={options(DISTRIBUTIONS)} onChange={(v) => patch({ distribution: v })} hint="How size and brightness are spread across the particles." />
          <Range label="Core" value={ap.mix.core} min={0} max={100} step={1} onChange={(v) => patch({ mix: { core: v } })} fmt={(v) => `${Math.round(v)}%`} />
          <Range label="Glow particles" value={ap.mix.glow} min={0} max={100} step={1} onChange={(v) => patch({ mix: { glow: v } })} fmt={(v) => `${Math.round(v)}%`} />
          <Range label="Atmospheric" value={ap.mix.atmospheric} min={0} max={100} step={1} onChange={(v) => patch({ mix: { atmospheric: v } })} fmt={(v) => `${Math.round(v)}%`} hint="Large, faint, soft particles for depth of field." />
          <Range label="Sparks" value={ap.mix.spark} min={0} max={100} step={1} onChange={(v) => patch({ mix: { spark: v } })} fmt={(v) => `${Math.round(v)}%`} />
        </Group>

        <Group title="Glow">
          <Toggle label="Glow" value={glow.enabled} onChange={(v) => patch({ glow: { enabled: v } })} />
          <Range label="Intensity" value={glow.intensity} min={0} max={2} step={0.01} onChange={(v) => patch({ glow: { intensity: v } })} />
          <Range label="Radius" value={glow.radius} min={0.5} max={8} step={0.05} onChange={(v) => patch({ glow: { radius: v } })} fmt={(v) => `${v.toFixed(1)}×`} hint="Glow radius as a multiple of the core radius." />
          <Range label="Softness" value={glow.softness} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { softness: v } })} fmt={pct} />
          <Range label="Outer halo" value={glow.halo} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { halo: v } })} fmt={pct} />
          <Select label="Falloff" value={glow.falloff} options={options(GLOW_FALLOFFS)} onChange={(v) => patch({ glow: { falloff: v } })} />
          <Range label="Share of particles" value={glow.probability} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { probability: v } })} fmt={pct} hint="Share of ordinary core particles that also get a glow." />
          <Range label="Brightness threshold" value={glow.threshold} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { threshold: v } })} fmt={pct} />
          <Range label="Radius variation" value={glow.variation} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { variation: v } })} fmt={pct} />
          <Range label="Speed response" value={glow.velocity} min={0} max={1} step={0.01} onChange={(v) => patch({ glow: { velocity: v } })} fmt={pct} hint="Fast particles are more likely to glow." />
          <ColorOpt label="Glow colour" value={glow.color} fallback="#9fd8ff" onChange={(v) => patch({ glow: { color: v } })} autoLabel="Particle colour" />
        </Group>

        <Group title="Depth">
          <Toggle label="Depth cues" value={ap.depth.enabled} onChange={(v) => patch({ depth: { enabled: v } })} />
          <Range label="Amount" value={ap.depth.amount} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { amount: v } })} fmt={pct} />
          <Range label="Near / far balance" value={ap.depth.layers} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { layers: v } })} fmt={pct} hint="0 = most particles far, 1 = most particles near." />
          <Range label="Perspective" value={ap.depth.perspective} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { perspective: v } })} fmt={pct} />
          <Range label="Far opacity" value={ap.depth.opacity} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { opacity: v } })} fmt={pct} />
          <Range label="Far brightness" value={ap.depth.brightness} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { brightness: v } })} fmt={pct} />
          <Range label="Idle drift" value={ap.depth.drift} min={0} max={1} step={0.01} onChange={(v) => patch({ depth: { drift: v } })} fmt={pct} hint="Slow movement that grows with depth. Rendering only, physics is untouched." />
        </Group>

        <Group title="Accents">
          <Range label="Glints" value={ap.accents.glints} min={0} max={1} step={0.01} onChange={(v) => patch({ accents: { glints: v } })} fmt={pct} />
          <Range label="Flicker" value={ap.accents.flicker} min={0} max={1} step={0.01} onChange={(v) => patch({ accents: { flicker: v } })} fmt={pct} />
          <Range label="Pulse" value={ap.accents.pulse} min={0} max={1} step={0.01} onChange={(v) => patch({ accents: { pulse: v } })} fmt={pct} />
        </Group>

        <Group title="Formation light">
          <Range label="Rim light" value={ap.light.rim} min={0} max={1} step={0.01} onChange={(v) => patch({ light: { rim: v } })} fmt={pct} />
          <Range label="Hollow" value={ap.light.hollow} min={0} max={1} step={0.01} onChange={(v) => patch({ light: { hollow: v } })} fmt={pct} hint="Dims the inside so the rim stands out." />
          <Range label="Sheen" value={ap.light.sheen} min={0} max={1} step={0.01} onChange={(v) => patch({ light: { sheen: v } })} fmt={pct} />
          <Range label="Sheen angle" value={ap.light.sheenAngle} min={0} max={360} step={1} onChange={(v) => patch({ light: { sheenAngle: v } })} fmt={deg} />
          <Range label="Sheen speed" value={ap.light.sheenSpeed} min={0} max={2} step={0.01} onChange={(v) => patch({ light: { sheenSpeed: v } })} />
          <Range label="Sheen width" value={ap.light.sheenWidth} min={0.05} max={0.6} step={0.01} onChange={(v) => patch({ light: { sheenWidth: v } })} />
        </Group>

        <Group title="Colour">
          <Segmented value={ap.color.mode} options={options(COLOR_RESPONSES)} onChange={(v) => patch({ color: { mode: v } })} />
          <ColorField label="Tint" value={ap.color.tint} onChange={(v) => patch({ color: { tint: v } })} />
          <Range label="Intensity" value={ap.color.intensity} min={0.3} max={2} step={0.01} onChange={(v) => patch({ color: { intensity: v } })} />
          <Range label="Hue variation" value={ap.color.hue} min={0} max={1} step={0.01} onChange={(v) => patch({ color: { hue: v } })} fmt={pct} />
          <Range label="Depth tint" value={ap.color.depthTint} min={0} max={1} step={0.01} onChange={(v) => patch({ color: { depthTint: v } })} fmt={pct} />
          <Range label="Speed response" value={ap.color.velocity} min={0} max={1} step={0.01} onChange={(v) => patch({ color: { velocity: v } })} fmt={pct} />
        </Group>

        <Group title="Particle form" hint="How the core particles are drawn.">
          <Select label="Form" value={form.kind} options={options(PARTICLE_FORMS)} onChange={(v) => patch({ form: { kind: v } })} />
          {form.kind !== "Dot" && (
            <>
              <Range label="Share of core particles" value={form.share} min={0} max={1} step={0.01} onChange={(v) => patch({ form: { share: v } })} fmt={pct} />
              <Select label="Alignment" value={form.align} options={options(FORM_ALIGNS)} onChange={(v) => patch({ form: { align: v } })} hint="Flow follows the structure flow field; Edge runs along the rim." />
              {(form.kind === "Strand" || form.kind === "Streak") && (
                <>
                  <Range label="Length" value={form.length} min={0.2} max={3} step={0.01} onChange={(v) => patch({ form: { length: v } })} />
                  <Range label="Line width" value={form.width} min={0.3} max={3} step={0.01} onChange={(v) => patch({ form: { width: v } })} fmt={(v) => `${v.toFixed(2)} px`} />
                  <Range label="Curl" value={form.curl} min={0} max={1} step={0.01} onChange={(v) => patch({ form: { curl: v } })} fmt={pct} />
                  <Range label="Taper" value={form.taper} min={0} max={1} step={0.01} onChange={(v) => patch({ form: { taper: v } })} fmt={pct} />
                </>
              )}
              {form.kind === "Petal" && <Range label="Petal width" value={form.aspect} min={0.15} max={1} step={0.01} onChange={(v) => patch({ form: { aspect: v } })} />}
              {form.kind !== "Strand" && form.kind !== "Streak" && <Range label="Form size" value={form.size} min={0.3} max={3} step={0.01} onChange={(v) => patch({ form: { size: v } })} />}
              <Range label="Spin" value={form.spin} min={0} max={2} step={0.01} onChange={(v) => patch({ form: { spin: v } })} hint="Petal flip and random rotation speed." />
              <Range label="Underlay glow" value={form.glow} min={0} max={1} step={0.01} onChange={(v) => patch({ form: { glow: v } })} fmt={pct} />
            </>
          )}
        </Group>

        <Group title="Structure" hint="Edge, interior pattern, flow, colour ramp and animation.">
          <Toggle label="Structure engine" value={st.enabled} onChange={(v) => patch({ structure: { enabled: v } })} />
          <Toggle label="Shape aware" value={st.shapeAware} onChange={(v) => patch({ structure: { shapeAware: v } })} hint="On: edges also follow the surface normals. Off: edges are measured from the centre only." />
          <h4 className="ap3-sub">Edge</h4>
          <Range label="Edge glow" value={st.edge.glow} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { edge: { glow: v } } })} fmt={pct} />
          <Range label="Edge width" value={st.edge.width} min={0.03} max={0.8} step={0.01} onChange={(v) => patch({ structure: { edge: { width: v } } })} />
          <ColorOpt label="Edge colour" value={st.edge.color} fallback="#fff2b8" onChange={(v) => patch({ structure: { edge: { color: v } } })} autoLabel="Particle colour" />
          <Range label="Edge colour amount" value={st.edge.colorAmount} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { edge: { colorAmount: v } } })} fmt={pct} />
          <Range label="Serration" value={st.edge.serration} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { edge: { serration: v } } })} fmt={pct} />
          <Range label="Serration scale" value={st.edge.serrationScale} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { edge: { serrationScale: v } } })} fmt={pct} />
          <Range label="Edge size" value={st.edge.size} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { edge: { size: v } } })} fmt={pct} />
          <h4 className="ap3-sub">Interior</h4>
          <Range label="Dim interior" value={st.interior.dim} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { interior: { dim: v } } })} fmt={pct} />
          <Select label="Pattern" value={st.interior.pattern} options={options(INTERIOR_PATTERNS)} onChange={(v) => patch({ structure: { interior: { pattern: v } } })} />
          {st.interior.pattern !== "None" && (
            <>
              <Range label="Pattern scale" value={st.interior.scale} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { interior: { scale: v } } })} />
              <Range label="Pattern strength" value={st.interior.strength} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { interior: { strength: v } } })} fmt={pct} />
              <Range label="Pattern angle" value={st.interior.angle} min={0} max={360} step={1} onChange={(v) => patch({ structure: { interior: { angle: v } } })} fmt={deg} />
              <Range label="Pattern warp" value={st.interior.warp} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { interior: { warp: v } } })} fmt={pct} />
            </>
          )}
          <h4 className="ap3-sub">Flow field</h4>
          <Range label="Contour" value={st.flow.contour} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { contour: v } } })} fmt={pct} hint="Follow the surface around the shape." />
          <Range label="Outward" value={st.flow.outward} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { outward: v } } })} fmt={pct} />
          <Range label="Curl noise" value={st.flow.curl} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { curl: v } } })} fmt={pct} />
          <Range label="Swirl" value={st.flow.swirl} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { swirl: v } } })} fmt={pct} />
          <Range label="Radial" value={st.flow.radial} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { radial: v } } })} fmt={pct} />
          <Range label="Directional" value={st.flow.directional} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { directional: v } } })} fmt={pct} />
          <Range label="Direction angle" value={st.flow.angle} min={0} max={360} step={1} onChange={(v) => patch({ structure: { flow: { angle: v } } })} fmt={deg} />
          <Range label="Noise scale" value={st.flow.scale} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { scale: v } } })} />
          <Range label="Flow speed" value={st.flow.speed} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { speed: v } } })} fmt={pct} />
          <Range label="Turbulence" value={st.flow.turbulence} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { flow: { turbulence: v } } })} fmt={pct} />
          <h4 className="ap3-sub">Colour ramp</h4>
          <Select label="Ramp mode" value={st.ramp.mode} options={options(RAMP_MODES)} onChange={(v) => patch({ structure: { ramp: { mode: v } } })} />
          {st.ramp.mode !== "Off" && (
            <>
              <StopsEditor stops={st.ramp.stops} onChange={(stops) => patch({ structure: { ramp: { stops } } })} />
              <Range label="Blend" value={st.ramp.blend} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { ramp: { blend: v } } })} fmt={pct} />
              <Range label="Shift" value={st.ramp.shift} min={-1} max={1} step={0.01} onChange={(v) => patch({ structure: { ramp: { shift: v } } })} />
              <Range label="Repeat" value={st.ramp.scale} min={0.25} max={3} step={0.01} onChange={(v) => patch({ structure: { ramp: { scale: v } } })} fmt={(v) => `${v.toFixed(2)}×`} />
              <Range label="Scroll speed" value={st.ramp.speed} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { ramp: { speed: v } } })} fmt={pct} />
              <Range label="Variation" value={st.ramp.variation} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { ramp: { variation: v } } })} fmt={pct} />
              {st.ramp.mode === "Axis" && <Range label="Axis angle" value={st.ramp.angle} min={0} max={360} step={1} onChange={(v) => patch({ structure: { ramp: { angle: v } } })} fmt={deg} />}
              {st.ramp.mode === "Edge to Core" && <Range label="Depth" value={st.ramp.span} min={0.2} max={1.5} step={0.01} onChange={(v) => patch({ structure: { ramp: { span: v } } })} />}
            </>
          )}
          <h4 className="ap3-sub">Animation</h4>
          <Select label="Wave" value={st.anim.waveMode} options={options(WAVE_MODES)} onChange={(v) => patch({ structure: { anim: { waveMode: v } } })} />
          {st.anim.waveMode !== "Off" && (
            <>
              <Range label="Wave strength" value={st.anim.waveStrength} min={0} max={1} step={0.01} onChange={(v) => patch({ structure: { anim: { waveStrength: v } } })} fmt={pct} />
              <Range label="Wave speed" value={st.anim.waveSpeed} min={0} max={2} step={0.01} onChange={(v) => patch({ structure: { anim: { waveSpeed: v } } })} />
              <Range label="Wave width" value={st.anim.waveWidth} min={0.04} max={0.5} step={0.01} onChange={(v) => patch({ structure: { anim: { waveWidth: v } } })} />
              <Range label="Wave cycles" value={st.anim.waveCycles} min={1} max={6} step={1} onChange={(v) => patch({ structure: { anim: { waveCycles: v } } })} />
            </>
          )}
          <Select label="Reveal" value={st.anim.revealMode} options={options(REVEAL_MODES)} onChange={(v) => patch({ structure: { anim: { revealMode: v } } })} />
          {st.anim.revealMode !== "Off" && (
            <>
              <Range label="Reveal time" value={st.anim.revealTime} min={0.5} max={20} step={0.1} onChange={(v) => patch({ structure: { anim: { revealTime: v } } })} fmt={secs} />
              <Range label="Hold time" value={st.anim.revealHold} min={0} max={20} step={0.1} onChange={(v) => patch({ structure: { anim: { revealHold: v } } })} fmt={secs} />
              <Range label="Reveal softness" value={st.anim.revealSoft} min={0.02} max={0.8} step={0.01} onChange={(v) => patch({ structure: { anim: { revealSoft: v } } })} />
            </>
          )}
          {(st.anim.waveMode === "Sweep" || st.anim.revealMode === "Sweep") && <Range label="Sweep angle" value={st.anim.angle} min={0} max={360} step={1} onChange={(v) => patch({ structure: { anim: { angle: v } } })} fmt={deg} />}
        </Group>
      </div>
    </div>
  );
}
