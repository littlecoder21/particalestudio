import type { ReactNode } from "react";
import "./appearance.css";
import {
  COLOR_RESPONSES, CORE_PROFILES, DISTRIBUTIONS, GLOW_FALLOFFS, PARTICLE_STYLES, QUALITY_LEVELS, TRAIL_BLENDS,
  defaultAppearance, normalizeAppearance, type AppearancePatch, type AppearanceSettings,
} from "./appearanceTypes";
import { appearancePresets } from "./appearancePresets";
import type { Studio2DPatch, Studio2DSettings } from "./types";

interface LookTile {
  name: string;
  tag?: string;
  color: string;
  accent: string;
}

interface AppearancePanelProps {
  studio: Studio2DSettings;
  onPatch: (patch: Studio2DPatch) => void;
  /** Full image-look scenes (they replace the current scene, like the other scene presets). */
  looks?: LookTile[];
  onLook?: (name: string) => void;
}

/* ---------------------------------------------------------------------------- small controls */

function Slider({ label, value, min, max, step = 0.01, onChange, hint, suffix = "", digits = 2 }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void;
  hint?: string; suffix?: string; digits?: number;
}) {
  return (
    <label className="ap-row">
      <span className="ap-row-head">
        <span>{label}</span>
        <output>{value.toFixed(digits)}{suffix}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function Select<T extends string>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void; hint?: string;
}) {
  return (
    <label className="ap-row">
      <span className="ap-row-head"><span>{label}</span></span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label className="ap-row ap-toggle">
      <span className="ap-row-head">
        <span>{label}</span>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      </span>
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function ColorField({ label, value, onChange, autoLabel }: {
  label: string; value: string; onChange: (value: string) => void; autoLabel?: string;
}) {
  return (
    <div className="ap-row">
      <span className="ap-row-head">
        <span>{label}</span>
        <span className="ap-color">
          <input type="color" value={value || "#ffffff"} onChange={(event) => onChange(event.target.value)} aria-label={label} />
          {autoLabel ? (
            <button type="button" className={`ap-mini ${value === "" ? "on" : ""}`} onClick={() => onChange("")}>{autoLabel}</button>
          ) : null}
        </span>
      </span>
    </div>
  );
}

function Group({ title, note, open = false, children }: { title: string; note?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="ap-group" open={open}>
      <summary>
        <span>{title}</span>
        {note ? <em>{note}</em> : null}
      </summary>
      <div className="ap-group-body">{children}</div>
    </details>
  );
}

/* ---------------------------------------------------------------------------------- the panel */

export function AppearancePanel({ studio, onPatch, looks = [], onLook }: AppearancePanelProps) {
  const a: AppearanceSettings = normalizeAppearance(studio.appearance);
  const set = (patch: AppearancePatch) => onPatch({ appearance: patch });
  const reset = () => onPatch({ appearance: { ...defaultAppearance(), enabled: a.enabled } });
  const mixTotal = a.mix.core + a.mix.glow + a.mix.atmospheric + a.mix.spark;
  const share = (value: number) => (mixTotal > 0 ? Math.round((value / mixTotal) * 100) : 0);

  return (
    <div className="section-content ap-panel">
      <div className="control-heading">
        <div>
          <h2>Particle appearance</h2>
          <p>How each particle is drawn: sharp cores, selective glow, depth and light. It never changes where particles go.</p>
        </div>
        <span>15</span>
      </div>

      <div className={`ap-master ${a.enabled ? "on" : ""}`}>
        <Toggle
          label="Appearance engine"
          checked={a.enabled}
          onChange={(enabled) => set({ enabled })}
          hint={a.enabled ? "Particles are drawn by the appearance engine." : "Off: particles look exactly as before."}
        />
        <Select label="Quality" value={a.quality} options={QUALITY_LEVELS} onChange={(quality) => set({ quality })}
          hint="High keeps every detail. Performance trims glow and streaks for weaker devices." />
        <Toggle label="Adaptive performance" checked={a.adaptive} onChange={(adaptive) => set({ adaptive })}
          hint="Gently eases glow back if the frame rate drops. The formation never changes." />
      </div>

      {looks.length > 0 && onLook ? (
        <Group title="Image looks" note="whole scenes" open>
          <p className="ap-note">Ready-made scenes modelled on particle references (dust figure, silk, spheres, star field). They replace the current scene.</p>
          <div className="ap-tiles">
            {looks.map((look) => (
              <button key={look.name} type="button" className="ap-tile" onClick={() => onLook(look.name)} title={look.tag}>
                <i style={{ background: `radial-gradient(circle at 35% 35%, ${look.accent}, ${look.color} 55%, #05070b 100%)` }} />
                <span>{look.name}</span>
              </button>
            ))}
          </div>
        </Group>
      ) : null}

      <Group title="Appearance presets" note="appearance only" open>
        <p className="ap-note">These only change how particles are drawn. Shape, count, motion and physics stay as they are.</p>
        <div className="ap-tiles">
          {appearancePresets.map((preset) => (
            <button key={preset.name} type="button" className="ap-tile" onClick={() => set(preset.patch)} title={preset.tag}>
              <i style={{ background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})` }} />
              <span>{preset.name}</span>
            </button>
          ))}
        </div>
      </Group>

      <Group title="Style & mix" note={`${share(a.mix.core)}% core`}>
        <Select label="Particle style" value={a.style} options={PARTICLE_STYLES} onChange={(style) => set({ style })}
          hint="The look of the main (core) particles." />
        <Slider label="Sharp core" value={a.mix.core} min={0} max={100} step={1} digits={0} suffix="" onChange={(core) => set({ mix: { core } })}
          hint={`${share(a.mix.core)}% of particles`} />
        <Slider label="Soft glow" value={a.mix.glow} min={0} max={100} step={1} digits={0} onChange={(glow) => set({ mix: { glow } })}
          hint={`${share(a.mix.glow)}% of particles`} />
        <Slider label="Atmospheric" value={a.mix.atmospheric} min={0} max={100} step={1} digits={0} onChange={(atmospheric) => set({ mix: { atmospheric } })}
          hint={`${share(a.mix.atmospheric)}% of particles`} />
        <Slider label="Spark" value={a.mix.spark} min={0} max={100} step={1} digits={0} onChange={(spark) => set({ mix: { spark } })}
          hint={`${share(a.mix.spark)}% of particles`} />
        <Select label="Distribution" value={a.distribution} options={DISTRIBUTIONS} onChange={(distribution) => set({ distribution })}
          hint="How size, brightness and opacity vary across particles." />
        <Slider label="Variation seed" value={a.seed} min={0} max={999} step={1} digits={0} onChange={(seed) => set({ seed })}
          hint="Changes which particle gets which look. The same seed always gives the same picture." />
      </Group>

      <Group title="Core particles">
        <Select label="Core profile" value={a.core.profile} options={CORE_PROFILES} onChange={(profile) => set({ core: { profile } })} />
        <Slider label="Size" value={a.core.size} min={0.2} max={3} onChange={(size) => set({ core: { size } })} />
        <Slider label="Size variation" value={a.core.sizeVariation} min={0} max={1} onChange={(sizeVariation) => set({ core: { sizeVariation } })} />
        <Slider label="Brightness" value={a.core.brightness} min={0} max={2} onChange={(brightness) => set({ core: { brightness } })} />
        <Slider label="Brightness variation" value={a.core.brightnessVariation} min={0} max={1} onChange={(brightnessVariation) => set({ core: { brightnessVariation } })} />
        <Slider label="Opacity" value={a.core.opacity} min={0} max={1} onChange={(opacity) => set({ core: { opacity } })} />
        <Slider label="Opacity variation" value={a.core.opacityVariation} min={0} max={1} onChange={(opacityVariation) => set({ core: { opacityVariation } })} />
        <Slider label="Edge sharpness" value={a.core.sharpness} min={0} max={1} onChange={(sharpness) => set({ core: { sharpness } })} />
        <Slider label="Micro particle scale" value={a.core.microScale} min={0.3} max={1.5} onChange={(microScale) => set({ core: { microScale } })}
          hint="Only affects sub-pixel particles. They stay visible without becoming blobs." />
      </Group>

      <Group title="Glow & halo">
        <Toggle label="Glow" checked={a.glow.enabled} onChange={(enabled) => set({ glow: { enabled } })} />
        <Slider label="Share of particles that glow" value={a.glow.probability} min={0} max={1} onChange={(probability) => set({ glow: { probability } })}
          hint="Keep this low: a few glowing particles look better than all of them." />
        <Slider label="Intensity" value={a.glow.intensity} min={0} max={2} onChange={(intensity) => set({ glow: { intensity } })} />
        <Slider label="Radius" value={a.glow.radius} min={0.5} max={8} step={0.1} onChange={(radius) => set({ glow: { radius } })} />
        <Slider label="Softness" value={a.glow.softness} min={0} max={1} onChange={(softness) => set({ glow: { softness } })} />
        <Select label="Falloff" value={a.glow.falloff} options={GLOW_FALLOFFS} onChange={(falloff) => set({ glow: { falloff } })} />
        <Slider label="Outer halo" value={a.glow.halo} min={0} max={1} onChange={(halo) => set({ glow: { halo } })}
          hint="Faint outer light on the brightest glowing particles (High quality)." />
        <Slider label="Brightness threshold" value={a.glow.threshold} min={0} max={1} onChange={(threshold) => set({ glow: { threshold } })}
          hint="Dim particles below this never glow." />
        <Slider label="Radius variation" value={a.glow.variation} min={0} max={1} onChange={(variation) => set({ glow: { variation } })} />
        <Slider label="Faster = more glow" value={a.glow.velocity} min={0} max={1} onChange={(velocity) => set({ glow: { velocity } })} />
        <ColorField label="Glow colour" value={a.glow.color} autoLabel="Particle colour" onChange={(color) => set({ glow: { color } })} />
      </Group>

      <Group title="Depth & layers">
        <Toggle label="Depth" checked={a.depth.enabled} onChange={(enabled) => set({ depth: { enabled } })}
          hint="Near particles are larger and brighter, far ones smaller and fainter." />
        <Slider label="Amount" value={a.depth.amount} min={0} max={1} onChange={(amount) => set({ depth: { amount } })} />
        <Slider label="Near / far balance" value={a.depth.layers} min={0} max={1} onChange={(layers) => set({ depth: { layers } })}
          hint="0 = mostly far, 0.5 = balanced, 1 = mostly near." />
        <Slider label="Perspective" value={a.depth.perspective} min={0} max={1} onChange={(perspective) => set({ depth: { perspective } })} />
        <Slider label="Depth opacity" value={a.depth.opacity} min={0} max={1} onChange={(opacity) => set({ depth: { opacity } })} />
        <Slider label="Depth brightness" value={a.depth.brightness} min={0} max={1} onChange={(brightness) => set({ depth: { brightness } })} />
        <Slider label="Pointer parallax" value={a.depth.parallax} min={0} max={1} onChange={(parallax) => set({ depth: { parallax } })}
          hint="A small render-only shift; particle positions are untouched." />
        <Slider label="Idle drift" value={a.depth.drift} min={0} max={1} onChange={(drift) => set({ depth: { drift } })} />
      </Group>

      <Group title="Colour response">
        <Select label="Colour mode" value={a.color.mode} options={COLOR_RESPONSES} onChange={(mode) => set({ color: { mode } })}
          hint="Original keeps your palette. Tint, White and Ice re-colour the light." />
        {a.color.mode === "Tint" ? <ColorField label="Tint" value={a.color.tint} onChange={(tint) => set({ color: { tint } })} /> : null}
        <Slider label="Colour intensity" value={a.color.intensity} min={0.3} max={2} onChange={(intensity) => set({ color: { intensity } })} />
        <Slider label="Hue variation" value={a.color.hue} min={0} max={1} onChange={(hue) => set({ color: { hue } })} />
        <Slider label="Depth tint" value={a.color.depthTint} min={0} max={1} onChange={(depthTint) => set({ color: { depthTint } })}
          hint="Far particles drift towards the tint colour." />
        <Slider label="Speed response" value={a.color.velocity} min={0} max={1} onChange={(velocity) => set({ color: { velocity } })}
          hint="Fast particles get brighter." />
      </Group>

      <Group title="Formation light" note="rim · sheen">
        <Slider label="Rim light" value={a.light.rim} min={0} max={1} onChange={(rim) => set({ light: { rim } })}
          hint="Brighter particles towards the edge of the formation (sphere rims, silhouettes)." />
        <Slider label="Hollow centre" value={a.light.hollow} min={0} max={1} onChange={(hollow) => set({ light: { hollow } })}
          hint="Dims the inside so the rim stands out." />
        <Slider label="Sheen" value={a.light.sheen} min={0} max={1} onChange={(sheen) => set({ light: { sheen } })}
          hint="A soft highlight that slowly sweeps across the formation." />
        <Slider label="Sheen angle" value={a.light.sheenAngle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(sheenAngle) => set({ light: { sheenAngle } })} />
        <Slider label="Sheen speed" value={a.light.sheenSpeed} min={0} max={2} onChange={(sheenSpeed) => set({ light: { sheenSpeed } })} />
        <Slider label="Sheen width" value={a.light.sheenWidth} min={0.05} max={0.6} onChange={(sheenWidth) => set({ light: { sheenWidth } })} />
      </Group>

      <Group title="Accents" note="glints · flicker">
        <Slider label="Glints" value={a.accents.glints} min={0} max={1} onChange={(glints) => set({ accents: { glints } })}
          hint="Rare tiny star flashes on bright particles." />
        <Slider label="Spark flicker" value={a.accents.flicker} min={0} max={1} onChange={(flicker) => set({ accents: { flicker } })} />
        <Slider label="Brightness pulse" value={a.accents.pulse} min={0} max={1} onChange={(pulse) => set({ accents: { pulse } })} />
        <Slider label="Pointer glints" value={a.accents.pointerGlints} min={0} max={1} onChange={(pointerGlints) => set({ accents: { pointerGlints } })}
          hint="Particles near the pointer sparkle." />
      </Group>

      <Group title="Motion streaks" note="fast particles only">
        <p className="ap-note">Short light streaks behind particles that move quickly. This is separate from the screen-persistence Trails in Look.</p>
        <Toggle label="Streaks" checked={a.trails.enabled} onChange={(enabled) => set({ trails: { enabled } })} />
        <Slider label="Length" value={a.trails.length} min={0} max={1} onChange={(length) => set({ trails: { length } })} />
        <Toggle label="Length follows speed" checked={a.trails.velocity} onChange={(velocity) => set({ trails: { velocity } })} />
        <Slider label="Opacity" value={a.trails.opacity} min={0} max={1} onChange={(opacity) => set({ trails: { opacity } })} />
        <Slider label="Tail fade" value={a.trails.fade} min={0} max={1} onChange={(fade) => set({ trails: { fade } })} />
        <Slider label="Width" value={a.trails.width} min={0.3} max={3} onChange={(width) => set({ trails: { width } })} suffix="px" />
        <Slider label="Brightness" value={a.trails.intensity} min={0} max={2} onChange={(intensity) => set({ trails: { intensity } })} />
        <Slider label="Softness" value={a.trails.softness} min={0} max={1} onChange={(softness) => set({ trails: { softness } })} />
        <Select label="Blend" value={a.trails.blend} options={TRAIL_BLENDS} onChange={(blend) => set({ trails: { blend } })} />
        <ColorField label="Streak colour" value={a.trails.color} autoLabel="Particle colour" onChange={(color) => set({ trails: { color } })} />
      </Group>

      <button type="button" className="ap-reset" onClick={reset}>Reset appearance settings</button>
    </div>
  );
}
