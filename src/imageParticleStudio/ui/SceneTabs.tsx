import { useState } from "react";
import { defaultCamera } from "../core/defaults";
import { FORCE_TYPES, INTERACTION_MODES } from "../core/types";
import type { ForceType, QualityPreset, RenderConfig } from "../core/types";
import { applyQuality } from "../rendering/quality";
import { addForce, removeForce } from "../state/operations";
import {
  Collapsible, ForceSlider, GColor, GN, GP, GSelect, GToggle, GVec3, Range, Section, Segmented, Select, Toggle, titleCase,
} from "./controls";
import { useStudio } from "./context";

export const FORCE_LABELS: Record<string, string> = {
  gravity: "Gravity", wind: "Wind", attraction: "Attraction point", repulsion: "Repulsion point", magnetic: "Magnetic", vortex: "Vortex", directional: "Directional",
  turbulence: "Turbulence", noise: "Noise field", radial: "Radial", explosive: "Explosive pulse", flow: "Flow field", floor: "Floor collider", sphere: "Sphere collider",
};

export function PhysicsTab() {
  const { project, store } = useStudio();
  const [type, setType] = useState<ForceType>("wind");
  return (
    <>
      <Section title="Simulation">
        <GToggle path="physics.enabled" label="Physics enabled" hint="When off, particles sit exactly on their formation target" />
        <GP path="physics.drag" /><GP path="physics.friction" /><GP path="physics.damping" />
        <GN path="physics.maxSpeed" label="Max speed" min={1} max={40} step={0.5} />
        <GN path="physics.restitution" label="Bounce (colliders)" min={0} max={1} />
        <GN path="physics.substeps" label="Sub-steps" min={1} max={4} step={1} hint="More steps = stiffer, steadier springs at a higher GPU cost" />
      </Section>

      <Section title="Force fields" right={<span className="s3-method">{project.forces.length} / 12</span>}>
        <div className="ips-row">
          <Select value={type} options={FORCE_TYPES.map((t) => ({ value: t, label: FORCE_LABELS[t] ?? titleCase(t) }))} onChange={setType} />
          <button type="button" className="s3-btn" onClick={() => store.update((p) => addForce(p, type))}>＋ Add</button>
        </div>
        <p className="s3-hint">Forces act on the simulated particles. Drag a field's handle in the viewport to move it. Floor and sphere are colliders.</p>
      </Section>
      {project.forces.length === 0 && <p className="s3-hint">No force fields yet.</p>}
      {project.forces.map((f, i) => (
        <Collapsible key={f.id} open={i === project.forces.length - 1} title={<><b>{FORCE_LABELS[f.type] ?? titleCase(f.type)}</b> <small>{f.enabled ? "" : "(off)"}</small></>}
          right={<span className="ips-asset-actions" onClick={(e) => e.preventDefault()}><button type="button" className="s3-x" onClick={() => store.update((p) => removeForce(p, f.id))} aria-label="Delete force">×</button></span>}>
          <Toggle label="Enabled" value={f.enabled} onChange={(v) => store.setValue(`forces.${i}.enabled`, v, `f:${f.id}:enabled`)} />
          <Select label="Type" value={f.type} options={FORCE_TYPES.map((t) => ({ value: t, label: FORCE_LABELS[t] ?? titleCase(t) }))} onChange={(v) => store.setValue(`forces.${i}.type`, v, `f:${f.id}:type`)} />
          {(["strength", "radius", "falloff", "speed", "influence", "scale", "animAmount", "animSpeed"] as const).map((k) => <ForceSlider key={k} index={i} force={f} path={k} />)}
          {(["position.0", "position.1", "position.2"] as const).map((k, n) => <ForceSlider key={k} index={i} force={f} path={k} label={`Position ${"XYZ"[n]}`} />)}
          {(["direction.0", "direction.1", "direction.2"] as const).map((k, n) => <ForceSlider key={k} index={i} force={f} path={k} label={`Direction ${"XYZ"[n]}`} />)}
        </Collapsible>
      ))}
    </>
  );
}

export function InteractionTab() {
  const { project, prefs, setPrefs } = useStudio();
  return (
    <>
      <Section title="Pointer & touch">
        <GToggle path="interaction.enabled" label="Interaction enabled" />
        <GSelect path="interaction.mode" label="Mode" options={INTERACTION_MODES.map((m) => ({ value: m, label: INTERACTION_LABELS[m] ?? titleCase(m) }))} />
        <GP path="interaction.radius" /><GP path="interaction.strength" />
        <GN path="interaction.falloff" label="Falloff" min={0} max={6} />
        <GN path="interaction.speed" label="Speed" min={0} max={4} />
        <GN path="interaction.influence" label="Influence" min={0} max={2} />
        <GP path="interaction.recovery" />
        <GN path="interaction.maxPointers" label="Simultaneous pointers" min={1} max={5} step={1} hint="Multi-touch: each finger is its own pointer" />
        <GToggle path="interaction.burst" label="Click / tap burst" hint="A tap fires a one-shot shock wave" />
      </Section>
      <Section title="Viewport tool">
        <Segmented value={prefs.tool} options={[{ value: "interact", label: "Interact with particles" }, { value: "camera", label: "Move camera" }]} onChange={(tool) => setPrefs({ tool })} />
        <p className="s3-hint">Interact: the pointer pushes particles. Camera: dragging pans (2D) or orbits (3D). Right button, middle button or Shift always move the camera; the wheel zooms and two fingers pinch.</p>
        {project.mode === "2d" && <p className="s3-hint">In 2D the camera pans and zooms. Switch to a 3D scene (Source tab) to orbit.</p>}
      </Section>
    </>
  );
}

export const INTERACTION_LABELS: Record<string, string> = {
  attract: "Attract", repel: "Repel", push: "Push (along motion)", pull: "Pull", scatter: "Scatter", swirl: "Swirl", magnetic: "Magnetic", ripple: "Ripple",
  distort: "Distort (soft)", explode: "Explode", reconstruct: "Reconstruct (heal)", local: "Local formation",
};

export function CameraTab() {
  const { project, store } = useStudio();
  const is3d = project.mode === "3d";
  return (
    <>
      <Section title={is3d ? "3D camera" : "2D view"}>
        {is3d && <GSelect path="camera.projection" label="Projection" options={[{ value: "perspective", label: "Perspective" }, { value: "orthographic", label: "Orthographic" }]} />}
        {is3d && project.camera.projection === "perspective" && <GP path="camera.fov" />}
        <GP path="camera.distance" label={is3d ? "Distance" : "Zoom (distance)"} />
        {is3d && <GP path="camera.yaw" />}
        {is3d && <GP path="camera.pitch" />}
        <GVec3 path="camera.target" label={is3d ? "Look-at" : "Pan"} range={2} />
        {is3d && <GP path="camera.autoRotate" />}
        <GN path="camera.near" label="Near plane" min={0.01} max={2} />
        <GN path="camera.far" label="Far plane" min={5} max={200} step={1} />
        <button type="button" className="s3-btn" onClick={() => store.update((p) => ({ ...p, camera: defaultCamera(p.mode) }))}>Reset camera</button>
      </Section>
      <p className="s3-hint">The camera can be animated on the timeline (yaw, pitch, distance, FOV, target, auto rotate) for orbit fly-arounds.</p>
    </>
  );
}

export function LightingTab() {
  const { project } = useStudio();
  return (
    <>
      <Section title="Light">
        <GToggle path="light.enabled" label="Lighting enabled" />
        <GP path="light.influence" /><GP path="light.ambient" /><GP path="light.intensity" />
        <GColor path="light.color" label="Colour" />
        <GP path="light.azimuth" /><GP path="light.elevation" /><GP path="light.specular" /><GP path="light.rim" />
      </Section>
      <p className="s3-hint">{project.light.enabled ? "Particles are shaded from the depth map's surface slope, so lighting is most visible with a depth method other than Flat." : "Turn lighting on to shade particles with a directional light, specular highlight and rim light."}</p>
    </>
  );
}

export function EnvironmentTab() {
  const { project } = useStudio();
  return (
    <>
      <Section title="Background">
        <GSelect path="background.mode" label="Mode" options={[{ value: "solid", label: "Solid colour" }, { value: "gradient", label: "Gradient" }, { value: "transparent", label: "Transparent" }]} />
        {project.background.mode !== "transparent" && <GColor path="background.color" label={project.background.mode === "gradient" ? "Top colour" : "Colour"} />}
        {project.background.mode === "gradient" && <GColor path="background.color2" label="Bottom colour" />}
      </Section>

      <Section title="Directional dispersion">
        <GP path="environment.dispersion.amount" /><GP path="environment.dispersion.angle" /><GP path="environment.dispersion.spread" />
        <GP path="environment.dispersion.start" /><GP path="environment.dispersion.distance" /><GP path="environment.dispersion.fade" />
        <GN path="environment.dispersion.edgeBias" label="Edge bias" min={0} max={1} hint="How much the break-up follows the subject's edges" />
        <GN path="environment.dispersion.noise" label="Noise" min={0} max={1} />
      </Section>

      <Section title="Floating dust">
        <GN path="environment.ambientCount" label="Count" min={0} max={200000} step={500} fmt={(v) => Math.round(v).toLocaleString("en-US")} />
        <GN path="environment.ambientSize" label="Size" min={0.2} max={4} />
        <GP path="environment.ambientOpacity" /><GP path="environment.ambientSpread" /><GP path="environment.ambientDrift" />
      </Section>
      <Section title="Background particles & streams">
        <GN path="environment.backgroundCount" label="Background particles" min={0} max={100000} step={500} fmt={(v) => Math.round(v).toLocaleString("en-US")} />
        <GP path="environment.backgroundOpacity" />
        <GN path="environment.streamCount" label="Stream particles" min={0} max={50000} step={250} fmt={(v) => Math.round(v).toLocaleString("en-US")} />
        <GP path="environment.streamSpeed" />
        <GN path="environment.streamAngle" label="Stream angle" min={-6.2832} max={6.2832} />
        <GN path="environment.streamLength" label="Stream length" min={0.2} max={6} />
        <GP path="environment.movementIntensity" />
      </Section>

      <Section title="Atmosphere & light">
        <GP path="environment.haze" /><GColor path="environment.hazeColor" label="Haze colour" />
        <GP path="environment.fog" /><GColor path="environment.fogColor" label="Fog colour" />
        <GP path="environment.scattering" />
        <GP path="environment.bloom" /><GP path="environment.bloomThreshold" /><GP path="environment.bloomRadius" />
        <GP path="environment.blur" /><GP path="environment.trails" /><GP path="environment.vignette" /><GP path="environment.grain" />
      </Section>

      <RenderSection />
    </>
  );
}

export const QUALITY_OPTIONS: { value: QualityPreset; label: string }[] = [
  { value: "low", label: "Low" }, { value: "medium", label: "Medium" }, { value: "high", label: "High" }, { value: "ultra", label: "Ultra" }, { value: "custom", label: "Custom" },
];

export function RenderSection() {
  const { project, store } = useStudio();
  const r = project.render;
  const edit = (patch: Partial<RenderConfig>) => store.update((p) => ({ ...p, render: { ...p.render, ...patch, quality: "custom" } }), { key: `render:${Object.keys(patch).join(",")}` });
  return (
    <Section title="Rendering quality">
      <Segmented value={r.quality} options={QUALITY_OPTIONS} onChange={(q) => store.update((p) => ({ ...p, render: applyQuality(p.render, q) }))} />
      <Range label="Particle cap" value={r.particleCap} min={5000} max={2_000_000} step={5000} fmt={(v) => Math.round(v).toLocaleString("en-US")} onChange={(v) => edit({ particleCap: v })} hint="Most particles ever drawn. Layers with more are thinned evenly" />
      <Range label="Render scale" value={r.renderScale} min={0.25} max={2} step={0.05} onChange={(v) => edit({ renderScale: v })} />
      <Range label="Target FPS" value={r.targetFps} min={20} max={120} step={5} onChange={(v) => edit({ targetFps: v })} />
      <Toggle label="Adaptive quality" value={r.adaptive} onChange={(v) => edit({ adaptive: v })} hint="Thins particles automatically when the frame rate drops, and restores them when it recovers" />
      <Toggle label="Post effects (bloom, haze, blur…)" value={r.postFx} onChange={(v) => edit({ postFx: v })} />
    </Section>
  );
}
