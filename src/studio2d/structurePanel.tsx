import "./structure.css";
import {
  EMISSION_KINDS, FILL_STYLES, FORM_ALIGNS, INTERIOR_PATTERNS, PARTICLE_FORMS, RAMP_MODES, REVEAL_MODES, WAVE_MODES,
  type AppearancePatch, type AppearanceSettings,
} from "./appearanceTypes";
import { structurePresets } from "./appearanceStructurePresets";
import { ColorField, Group, Select, Slider, Toggle } from "./appearanceControls";

interface StructurePanelProps {
  a: AppearanceSettings;
  set: (patch: AppearancePatch) => void;
}

const QUICK_RAMPS: Array<{ name: string; stops: string[] }> = [
  { name: "Gold to ember", stops: ["#ffe27a", "#f4b13c", "#ff8a4a", "#e8566a"] },
  { name: "Neon", stops: ["#ff1fa0", "#ff63c0", "#ffd6f0", "#ffffff"] },
  { name: "Glacier", stops: ["#a8f2ff", "#2fa8ff", "#143c9a"] },
  { name: "Amber", stops: ["#ffe6a0", "#ff9a2a", "#8a3c12"] },
  { name: "Aurora", stops: ["#3dffb5", "#2fb6ff", "#8a5cff", "#ff4fd0"] },
  { name: "Mono", stops: ["#ffffff", "#9aa6b8", "#3a4252"] },
];

function RampEditor({ a, set }: StructurePanelProps) {
  const ramp = a.structure.ramp;
  const setStops = (stops: string[]) => set({ structure: { ramp: { stops } } });
  const change = (index: number, value: string) => setStops(ramp.stops.map((stop, i) => (i === index ? value : stop)));
  const remove = (index: number) => { if (ramp.stops.length > 2) setStops(ramp.stops.filter((_, i) => i !== index)); };
  const add = () => { if (ramp.stops.length < 6) setStops([...ramp.stops, ramp.stops[ramp.stops.length - 1]]); };
  return (
    <div className="st-ramp">
      <div className="st-ramp-bar" style={{ background: `linear-gradient(90deg, ${ramp.stops.join(", ")})` }} aria-hidden="true" />
      <div className="st-stops">
        {ramp.stops.map((stop, index) => (
          <span key={index} className="st-stop">
            <input type="color" value={stop} onChange={(event) => change(index, event.target.value)} aria-label={`Ramp colour ${index + 1}`} />
            <button type="button" className="ap-mini" onClick={() => remove(index)} disabled={ramp.stops.length <= 2} aria-label={`Remove colour ${index + 1}`}>×</button>
          </span>
        ))}
        <button type="button" className="ap-mini" onClick={add} disabled={ramp.stops.length >= 6}>+ colour</button>
      </div>
      <div className="st-quick">
        {QUICK_RAMPS.map((entry) => (
          <button key={entry.name} type="button" className="ap-mini" onClick={() => setStops(entry.stops)}
            style={{ backgroundImage: `linear-gradient(90deg, ${entry.stops.join(", ")})` }} title={entry.name}>
            <span>{entry.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function StructurePanel({ a, set }: StructurePanelProps) {
  const st = a.structure;
  const form = a.form;
  const lineForm = form.kind === "Strand" || form.kind === "Streak";
  const shaped = form.kind !== "Dot";
  const needsFlow = shaped && form.align === "Flow" && (lineForm || form.kind === "Petal");
  const on = st.enabled;

  return (
    <>
      <Group title="Shape recipes" note="any shape" open>
        <p className="ap-note">
          Looks that read the silhouette of the shape on screen. Load any shape first (library, SVG, designer, generator, text), then click a recipe.
          Recipes only change appearance, never the shape, count or motion.
        </p>
        <div className="ap-tiles">
          {structurePresets.map((preset) => (
            <button key={preset.name} type="button" className="ap-tile" onClick={() => set(preset.patch)} title={preset.tag}>
              <i style={{ background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})` }} />
              <span>{preset.name}</span>
            </button>
          ))}
        </div>
      </Group>

      <Group title="Shape structure" note={on ? "on" : "off"} open>
        <Toggle label="Read the silhouette" checked={on} onChange={(enabled) => set({ structure: { enabled } })}
          hint="Finds the edge, the inside and the flow of whatever formation is on screen. Edge light, patterns, ramps, emission and fill all build on it." />
        <Slider label="Analysis detail" value={st.detail} min={0} max={1} onChange={(detail) => set({ structure: { detail } })}
          hint="Higher follows fine outlines more closely and costs a little more." />
        <Toggle label="Rim and hollow follow the shape" checked={st.shapeAware} onChange={(shapeAware) => set({ structure: { shapeAware } })}
          hint="Formation light (rim, hollow centre) uses the real silhouette instead of a circle." />
        <p className="ap-note">Scattered fields with no clear silhouette (star fields, full-screen dust) simply skip these features.</p>
      </Group>

      <Group title="Particle form" note={form.kind}>
        <Select label="Form" value={form.kind} options={PARTICLE_FORMS} onChange={(kind) => set({ form: { kind } })}
          hint="Strand and Streak draw each particle as a flow-aligned thread. Petal is a flipping confetti disc. Ring, Cross, Star and Diamond are shaped points." />
        {shaped ? (
          <Slider label="Share of core particles" value={form.share} min={0} max={1} onChange={(share) => set({ form: { share } })}
            hint="The rest stay round dots." />
        ) : null}
        {lineForm ? (
          <>
            <Slider label="Length" value={form.length} min={0.2} max={3} onChange={(length) => set({ form: { length } })} />
            <Slider label="Width" value={form.width} min={0.3} max={3} onChange={(width) => set({ form: { width } })} suffix="px" />
            {form.kind === "Strand" ? (
              <Slider label="Curl" value={form.curl} min={0} max={1} onChange={(curl) => set({ form: { curl } })}
                hint="How closely strands bend with the flow field." />
            ) : null}
            <Slider label="Taper" value={form.taper} min={0} max={1} onChange={(taper) => set({ form: { taper } })} />
            <Slider label="Soft underlay" value={form.glow} min={0} max={1} onChange={(glow) => set({ form: { glow } })} />
          </>
        ) : null}
        {form.kind === "Petal" ? (
          <>
            <Slider label="Petal width" value={form.aspect} min={0.15} max={1} onChange={(aspect) => set({ form: { aspect } })} />
            <Slider label="Flip speed" value={form.spin} min={0} max={2} onChange={(spin) => set({ form: { spin } })} />
          </>
        ) : null}
        {shaped && !lineForm && form.kind !== "Petal" ? (
          <Slider label="Spin" value={form.spin} min={0} max={2} onChange={(spin) => set({ form: { spin } })} />
        ) : null}
        {shaped && !lineForm ? (
          <Slider label="Form size" value={form.size} min={0.3} max={3} onChange={(size) => set({ form: { size } })} />
        ) : null}
        {lineForm || form.kind === "Petal" ? (
          <Select label="Aligned to" value={form.align} options={FORM_ALIGNS} onChange={(align) => set({ form: { align } })}
            hint={needsFlow ? "Flow uses the field below (it switches the silhouette analysis on by itself)." : undefined} />
        ) : null}
      </Group>

      <Group title="Edge light" note="silhouette">
        <Slider label="Edge glow" value={st.edge.glow} min={0} max={1} onChange={(glow) => set({ structure: { edge: { glow } } })}
          hint="Brighter, glowing particles along the real outline." />
        <Slider label="Edge width" value={st.edge.width} min={0.03} max={0.8} onChange={(width) => set({ structure: { edge: { width } } })} />
        <Slider label="Edge growth" value={st.edge.size} min={0} max={1} onChange={(size) => set({ structure: { edge: { size } } })} />
        <ColorField label="Edge colour" value={st.edge.color} autoLabel="Particle colour" onChange={(color) => set({ structure: { edge: { color } } })} />
        <Slider label="Edge colour amount" value={st.edge.colorAmount} min={0} max={1} onChange={(colorAmount) => set({ structure: { edge: { colorAmount } } })} />
        <Slider label="Lace" value={st.edge.serration} min={0} max={1} onChange={(serration) => set({ structure: { edge: { serration } } })}
          hint="Bright, irregular flecks along the edge." />
        <Slider label="Lace size" value={st.edge.serrationScale} min={0} max={1} onChange={(serrationScale) => set({ structure: { edge: { serrationScale } } })} />
      </Group>

      <Group title="Interior" note={st.interior.pattern}>
        <Slider label="Dim the inside" value={st.interior.dim} min={0} max={1} onChange={(dim) => set({ structure: { interior: { dim } } })}
          hint="Darkens everything away from the edge, for any silhouette." />
        <Select label="Pattern" value={st.interior.pattern} options={INTERIOR_PATTERNS} onChange={(pattern) => set({ structure: { interior: { pattern } } })}
          hint="Contours follow the outline, Radial Fans radiate from the centre, Lattice and Hex Mesh make a dot grid, Veins are branching ridges." />
        {st.interior.pattern !== "None" ? (
          <>
            <Slider label="Pattern strength" value={st.interior.strength} min={0} max={1} onChange={(strength) => set({ structure: { interior: { strength } } })} />
            <Slider label="Pattern spacing" value={st.interior.scale} min={0} max={1} onChange={(scale) => set({ structure: { interior: { scale } } })} />
            <Slider label="Pattern warp" value={st.interior.warp} min={0} max={1} onChange={(warp) => set({ structure: { interior: { warp } } })} />
            {st.interior.pattern === "Lattice" || st.interior.pattern === "Hex Mesh" ? (
              <Slider label="Pattern angle" value={st.interior.angle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(angle) => set({ structure: { interior: { angle } } })} />
            ) : null}
          </>
        ) : null}
      </Group>

      <Group title="Flow field" note="strands · wisps">
        <p className="ap-note">The invisible field that strands, petals and wisps follow. Mix its ingredients; nothing here moves the particles themselves.</p>
        <Slider label="Along the outline" value={st.flow.contour} min={0} max={1} onChange={(contour) => set({ structure: { flow: { contour } } })} />
        <Slider label="Outwards" value={st.flow.outward} min={0} max={1} onChange={(outward) => set({ structure: { flow: { outward } } })} />
        <Slider label="Curl noise" value={st.flow.curl} min={0} max={1} onChange={(curl) => set({ structure: { flow: { curl } } })} />
        <Slider label="Swirl" value={st.flow.swirl} min={0} max={1} onChange={(swirl) => set({ structure: { flow: { swirl } } })} />
        <Slider label="Radial" value={st.flow.radial} min={0} max={1} onChange={(radial) => set({ structure: { flow: { radial } } })} />
        <Slider label="Directional" value={st.flow.directional} min={0} max={1} onChange={(directional) => set({ structure: { flow: { directional } } })} />
        {st.flow.directional > 0 ? (
          <Slider label="Direction" value={st.flow.angle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(angle) => set({ structure: { flow: { angle } } })} />
        ) : null}
        <Slider label="Feature size" value={st.flow.scale} min={0} max={1} onChange={(scale) => set({ structure: { flow: { scale } } })} />
        <Slider label="Turbulence" value={st.flow.turbulence} min={0} max={1} onChange={(turbulence) => set({ structure: { flow: { turbulence } } })} />
        <Slider label="Evolution speed" value={st.flow.speed} min={0} max={1} onChange={(speed) => set({ structure: { flow: { speed } } })} />
        <Slider label="Edge-only outline flow" value={st.flow.localize} min={0} max={1} onChange={(localize) => set({ structure: { flow: { localize } } })}
          hint="1 = follow the outline near the edge, noise inside." />
      </Group>

      <Group title="Colour ramp" note={st.ramp.mode}>
        <Select label="Ramp mapped by" value={st.ramp.mode} options={RAMP_MODES} onChange={(mode) => set({ structure: { ramp: { mode } } })}
          hint="Edge to Core colours by distance from the outline. Axis runs across the shape. Radial, Angle and Noise are the other maps." />
        {st.ramp.mode !== "Off" ? (
          <>
            <RampEditor a={a} set={set} />
            <Slider label="Ramp strength" value={st.ramp.blend} min={0} max={1} onChange={(blend) => set({ structure: { ramp: { blend } } })}
              hint="Below 1 keeps some of the particle's own palette colour." />
            {st.ramp.mode === "Axis" ? (
              <Slider label="Axis angle" value={st.ramp.angle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(angle) => set({ structure: { ramp: { angle } } })} />
            ) : null}
            {st.ramp.mode === "Edge to Core" ? (
              <Slider label="Depth reached" value={st.ramp.span} min={0.2} max={1.5} onChange={(span) => set({ structure: { ramp: { span } } })} />
            ) : null}
            <Slider label="Shift" value={st.ramp.shift} min={-1} max={1} onChange={(shift) => set({ structure: { ramp: { shift } } })} />
            <Slider label="Repeat" value={st.ramp.scale} min={0.25} max={3} onChange={(scale) => set({ structure: { ramp: { scale } } })} />
            <Slider label="Scroll speed" value={st.ramp.speed} min={0} max={1} onChange={(speed) => set({ structure: { ramp: { speed } } })} />
            <Slider label="Colour jitter" value={st.ramp.variation} min={0} max={1} onChange={(variation) => set({ structure: { ramp: { variation } } })} />
          </>
        ) : null}
      </Group>

      <Group title="Edge emission" note="companions">
        <p className="ap-note">Edge particles release small companions that drift outwards, fade and respawn. Everything follows the shape.</p>
        <Slider label="Amount" value={st.emission.amount} min={0} max={1} onChange={(amount) => set({ structure: { emission: { amount } } })} />
        {st.emission.amount > 0 ? (
          <>
            <Select label="Companion" value={st.emission.kind} options={EMISSION_KINDS} onChange={(kind) => set({ structure: { emission: { kind } } })} />
            <Slider label="Reach" value={st.emission.reach} min={0.05} max={1.5} onChange={(reach) => set({ structure: { emission: { reach } } })} />
            <Slider label="Speed" value={st.emission.speed} min={0} max={1} onChange={(speed) => set({ structure: { emission: { speed } } })} />
            <Slider label="Sideways curl" value={st.emission.curl} min={0} max={1} onChange={(curl) => set({ structure: { emission: { curl } } })} />
            <Slider label="Size" value={st.emission.size} min={0.3} max={3} onChange={(size) => set({ structure: { emission: { size } } })} />
            <Slider label="Opacity" value={st.emission.opacity} min={0} max={1} onChange={(opacity) => set({ structure: { emission: { opacity } } })} />
            <Slider label="Companions per particle" value={st.emission.count} min={1} max={3} step={1} digits={0} onChange={(count) => set({ structure: { emission: { count } } })} />
          </>
        ) : null}
      </Group>

      <Group title="Interior fill" note="extra points">
        <p className="ap-note">Adds points inside the silhouette, even for outline-only shapes. They take the colour and light of the nearest real particles.</p>
        <Slider label="Amount" value={st.fill.amount} min={0} max={2} onChange={(amount) => set({ structure: { fill: { amount } } })}
          hint="Extra points as a multiple of the particle count." />
        {st.fill.amount > 0 ? (
          <>
            <Select label="Layout" value={st.fill.style} options={FILL_STYLES} onChange={(style) => set({ structure: { fill: { style } } })} />
            <Slider label="Size" value={st.fill.size} min={0.3} max={3} onChange={(size) => set({ structure: { fill: { size } } })} />
            <Slider label="Brightness" value={st.fill.brightness} min={0} max={2} onChange={(brightness) => set({ structure: { fill: { brightness } } })} />
            <Slider label="Twinkle" value={st.fill.twinkle} min={0} max={1} onChange={(twinkle) => set({ structure: { fill: { twinkle } } })} />
            <Slider label="Fade near edge" value={st.fill.edgeFade} min={0} max={1} onChange={(edgeFade) => set({ structure: { fill: { edgeFade } } })} />
            {st.fill.style !== "Polar" && st.fill.style !== "Jitter" ? (
              <Slider label="Lattice angle" value={st.fill.angle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(angle) => set({ structure: { fill: { angle } } })} />
            ) : null}
          </>
        ) : null}
      </Group>

      <Group title="Waves & reveal" note="animation">
        <Select label="Light wave" value={st.anim.waveMode} options={WAVE_MODES} onChange={(waveMode) => set({ structure: { anim: { waveMode } } })}
          hint="A band of light that travels across the shape, along the outline depth, outwards from the centre or through noise." />
        {st.anim.waveMode !== "Off" ? (
          <>
            <Slider label="Wave strength" value={st.anim.waveStrength} min={0} max={1} onChange={(waveStrength) => set({ structure: { anim: { waveStrength } } })} />
            <Slider label="Wave speed" value={st.anim.waveSpeed} min={0} max={2} onChange={(waveSpeed) => set({ structure: { anim: { waveSpeed } } })} />
            <Slider label="Wave width" value={st.anim.waveWidth} min={0.04} max={0.5} onChange={(waveWidth) => set({ structure: { anim: { waveWidth } } })} />
            <Slider label="Waves across the shape" value={st.anim.waveCycles} min={1} max={6} step={1} digits={0} onChange={(waveCycles) => set({ structure: { anim: { waveCycles } } })} />
          </>
        ) : null}
        <Select label="Reveal" value={st.anim.revealMode} options={REVEAL_MODES} onChange={(revealMode) => set({ structure: { anim: { revealMode } } })}
          hint="The shape assembles, holds, dissolves and starts again." />
        {st.anim.revealMode !== "Off" ? (
          <>
            <Slider label="Reveal time" value={st.anim.revealTime} min={0.5} max={20} step={0.1} digits={1} suffix="s" onChange={(revealTime) => set({ structure: { anim: { revealTime } } })} />
            <Slider label="Hold" value={st.anim.revealHold} min={0} max={20} step={0.1} digits={1} suffix="s" onChange={(revealHold) => set({ structure: { anim: { revealHold } } })} />
            <Slider label="Softness" value={st.anim.revealSoft} min={0.02} max={0.8} onChange={(revealSoft) => set({ structure: { anim: { revealSoft } } })} />
          </>
        ) : null}
        {st.anim.waveMode === "Sweep" || st.anim.revealMode === "Sweep" ? (
          <Slider label="Sweep angle" value={st.anim.angle} min={0} max={360} step={1} digits={0} suffix="°" onChange={(angle) => set({ structure: { anim: { angle } } })} />
        ) : null}
      </Group>
    </>
  );
}
