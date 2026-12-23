/**
 * The Emission tab: the layer's particle emitter. The image stays clean; particles stream out of it in the direction you choose,
 * grow, fly, fade and vanish, in an endless loop. Only the controls that matter for the current style / direction are shown
 * (ui/emitterControls.ts), so every slider on screen does something.
 */
import { useRef } from "react";
import { AreaControls } from "./AreaControls";
import { COMPASS, wrapAngle } from "../core/emitter";
import { defaultEmitter } from "../core/defaults";
import type { Emitter, EmitStyle } from "../core/types";
import { Segmented, Section } from "./controls";
import { LColor, LP, LSelect, LToggle } from "./controls";
import { emitterControls } from "./emitterControls";
import { useStudio } from "./context";

const deg = (v: number): string => `${Math.round((v * 180) / Math.PI)}°`;
const degWrapped = (v: number): string => `${Math.round((wrapAngle(v) * 180) / Math.PI) % 360}°`;
const seconds = (v: number): string => `${v.toFixed(1)} s`;

const STYLE_INFO: Record<EmitStyle, { label: string; hint: string }> = {
  stream: { label: "Stream", hint: "Continuous: every moment new particles leave the image." },
  burst: { label: "Burst", hint: "Pulses: a puff of particles is released every cycle." },
  sweep: { label: "Sweep", hint: "A wave of emission travels across the image along the direction angle." },
  ripple: { label: "Ripple", hint: "Rings of emission spread from the centre of the image outwards." },
  peel: { label: "Peel", hint: "A directional front lifts particles from the facing edge and peels inward, like wind or dispersion." },
};

/** Quick starts: complete emitter set-ups (the same ones the Emission presets use, reduced to the emitter). */
const QUICK: { label: string; patch: Partial<Emitter> }[] = [
  { label: "Drift left", patch: { style: "stream", direction: "angle", angle: Math.PI, spread: 0.45, reach: 1.7, life: 3.8, count: 90_000, facing: 0.75, drag: 1.4, turbulence: 0.4, sizeEnd: 0.35, ramp: 3.2 } },
  { label: "Embers up", patch: { style: "stream", direction: "angle", angle: Math.PI / 2, spread: 0.7, reach: 1.5, life: 3.2, count: 100_000, source: "bright", gravity: -0.35, turbulence: 0.65, size: 0.85, sizeEnd: 0.1, tint: "#ff7a2a", tintAmount: 0.85, twinkle: 0.6, blend: "additive" } },
  { label: "All around", patch: { style: "stream", direction: "radial", spread: 0.45, reach: 0.9, life: 3.4, count: 90_000, source: "all", drag: 1.6, turbulence: 0.5, sizeEnd: 0.2, ramp: 3 } },
  { label: "Burst loop", patch: { style: "burst", direction: "radial", spread: 0.5, period: 4, life: 2.6, reach: 2.2, count: 110_000, drag: 3, streak: 0.3, sizeEnd: 0.2, delay: 0.8, ramp: 0.2 } },
];

/** Draggable direction dial: the handle is the flow direction, the wedge is the cone spread, the ring is the reach. */
export function DirectionDial({ angle, spread, reach, onAngle, label }: { angle: number; spread: number; reach: number; onAngle: (a: number) => void; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const R = 46;
  const point = (a: number, r: number): [number, number] => [Math.cos(a) * r, -Math.sin(a) * r];
  const [hx, hy] = point(angle, R);
  const full = spread >= Math.PI - 0.02;
  const [x1, y1] = point(angle - spread, R), [x2, y2] = point(angle + spread, R);
  const wedge = full ? "" : `M0 0 L${x1.toFixed(2)} ${y1.toFixed(2)} A${R} ${R} 0 ${spread * 2 > Math.PI ? 1 : 0} 0 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
  const ring = R * (0.35 + 0.65 * Math.min(1, reach / 4));
  const update = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    let a = Math.atan2(-(e.clientY - (b.top + b.height / 2)), e.clientX - (b.left + b.width / 2));
    if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12);
    onAngle(wrapAngle(a));
  };
  return (
    <svg
      ref={ref} className="ips-dial" viewBox="-60 -60 120 120" role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round((wrapAngle(angle) * 180) / Math.PI)}
      onPointerDown={(e) => { (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId); update(e); }}
      onPointerMove={(e) => { if (e.buttons) update(e); }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? Math.PI / 12 : Math.PI / 36;
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") { onAngle(wrapAngle(angle + step)); e.preventDefault(); }
        if (e.key === "ArrowRight" || e.key === "ArrowUp") { onAngle(wrapAngle(angle - step)); e.preventDefault(); }
      }}
    >
      <circle className="ips-dial-ring" r={R} />
      <circle className="ips-dial-reach" r={ring} />
      {full ? <circle className="ips-dial-wedge" r={R} /> : <path className="ips-dial-wedge" d={wedge} />}
      <line className="ips-dial-axis" x1={0} y1={0} x2={hx} y2={hy} />
      <circle className="ips-dial-core" r={3.5} />
      <circle className="ips-dial-handle" cx={hx} cy={hy} r={6} />
    </svg>
  );
}

export const PAD: { label: string; title: string; key: keyof typeof COMPASS | "all" }[] = [
  { label: "↖", title: "Up-left", key: "upLeft" }, { label: "↑", title: "Up", key: "up" }, { label: "↗", title: "Up-right", key: "upRight" },
  { label: "←", title: "Left", key: "left" }, { label: "◎", title: "All around", key: "all" }, { label: "→", title: "Right", key: "right" },
  { label: "↙", title: "Down-left", key: "downLeft" }, { label: "↓", title: "Down", key: "down" }, { label: "↘", title: "Down-right", key: "downRight" },
];

export function EmissionTab() {
  const { layer, project, setLayer, setPrefs, runtime } = useStudio();
  if (!layer) return <p className="s3-hint">Add an image first.</p>;
  const e = layer.emitter;
  const is3d = project.mode === "3d";
  const show = emitterControls(e, is3d);
  const setDirection = (a: number) => { if (e.direction !== "angle") setLayer("emitter.direction", "angle"); setLayer("emitter.angle", wrapAngle(a)); };

  return (
    <>
      <Section title="Particle emission">
        <label className="ips-emit-switch">
          <input type="checkbox" checked={e.enabled} onChange={(ev) => setLayer("emitter.enabled", ev.target.checked)} />
          <span><b>Emit particles from the image</b><small>The picture stays clear. Particles flow out of it, grow, fly, fade and vanish, forever.</small></span>
        </label>
        {!e.enabled && (
          <>
            <p className="s3-hint">Pick a quick start, or switch it on and shape it below.</p>
            <div className="ips-quick">
              {QUICK.map((q) => (
                <button key={q.label} type="button" className="ips-chip" onClick={() => setLayer("emitter", { ...defaultEmitter(), enabled: true, ...q.patch })}>{q.label}</button>
              ))}
            </div>
          </>
        )}
        {e.enabled && (
          <div className="ips-row">
            <button type="button" className="s3-btn" onClick={() => runtime()?.restart()} title="Start the animation clock again: the image is clean, then the emission builds up">Replay from clean image</button>
          </div>
        )}
        <p className="s3-hint">Emission adds new particles and leaves the picture whole. To make the picture itself break into dust, <button type="button" className="ips-link" onClick={() => setPrefs({ tab: "environment" })}>animate directional dispersion</button>.</p>
      </Section>

      {e.enabled && (
        <>
          <Section title="Emit from">
            <AreaControls target="emitter" />
          </Section>

          <Section title="Style">
            <Segmented<EmitStyle> value={e.style} options={(Object.keys(STYLE_INFO) as EmitStyle[]).map((s) => ({ value: s, label: STYLE_INFO[s].label }))} onChange={(v) => setLayer("emitter.style", v)} />
            <p className="s3-hint">{STYLE_INFO[e.style].hint}</p>
          </Section>

          <Section title="Direction">
            <Segmented value={e.direction} options={[{ value: "angle", label: "Angle" }, { value: "radial", label: "All around" }, { value: "edges", label: "Edges out" }]} onChange={(v) => setLayer("emitter.direction", v)} />
            <p className="s3-hint">
              {e.direction === "angle" && "Every particle flies along one chosen direction (spread makes a cone)."}
              {e.direction === "radial" && "Particles fly away from the centre of the image, in every direction around it."}
              {e.direction === "edges" && "Particles leave along the outline of the subject, away from it."}
            </p>
            {show.has("angle") && (
              <div className="ips-dialwrap">
                <DirectionDial angle={e.angle} spread={e.direction === "angle" ? e.spread : 0} reach={e.reach} label={e.style === "sweep" ? "Sweep direction" : "Flow direction"} onAngle={(a) => setLayer("emitter.angle", a)} />
                {e.direction === "angle" && (
                  <div className="ips-pad" role="group" aria-label="Quick directions">
                    {PAD.map((b) => {
                      const on = b.key === "all" ? false : Math.abs(Math.atan2(Math.sin(e.angle - COMPASS[b.key]), Math.cos(e.angle - COMPASS[b.key]))) < 0.05;
                      return (
                        <button key={b.title} type="button" title={b.title} aria-label={b.title} className={on ? "on" : ""} onClick={() => (b.key === "all" ? setLayer("emitter.direction", "radial") : setDirection(COMPASS[b.key]))}>{b.label}</button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
            {show.has("angle") && <LP path="emitter.angle" label={e.style === "sweep" && e.direction !== "angle" ? "Sweep angle" : "Angle"} fmt={degWrapped} hint="0° flies right, 90° up, 180° left, 270° down" />}
            {show.has("elevation") && <LP path="emitter.elevation" label="Depth tilt" fmt={deg} hint="Tilts the flow towards or away from the camera" />}
            <LP path="emitter.spread" label="Spread (cone)" fmt={deg} hint="0° is a thin jet, 180° spreads in every direction" />
            {show.has("facing") && <LP path="emitter.facing" label="Launch from the facing side" hint="Prefer particles on the side of the image the flow leaves from" />}
            <LToggle path="emitter.reverse" label="Flow into the image" hint="Particles appear far away and are drawn into the picture, then vanish" />
          </Section>

          <Section title="Timing">
            <LP path="emitter.life" label="Particle life" fmt={seconds} />
            <LP path="emitter.lifeVariation" label="Life variation" />
            {show.has("period") && <LP path="emitter.period" label={e.style === "burst" ? "Time between bursts" : "Time between waves"} fmt={seconds} />}
            {show.has("wave") && <LP path="emitter.wave" label={e.style === "sweep" ? "Sweep duration" : "Ring spread"} hint="Share of the cycle the wave needs to cross the image" />}
            <LToggle path="emitter.prewarm" label="Already flowing at the start" hint="Off: the image starts clean and the emission builds up" />
            {show.has("delay") && <LP path="emitter.delay" label="Start delay" fmt={seconds} hint="Seconds the image stays completely clean" />}
            {show.has("ramp") && <LP path="emitter.ramp" label="Build-up time" fmt={seconds} hint="How long the stream takes to grow to full strength" />}
            <LP path="emitter.intensity" label="Intensity" hint="Share of the particles that are visible (animatable)" />
          </Section>

          <Section title="Source">
            <LP path="emitter.count" label="Emitted particles" hint="Size of the pool that is reused forever; more is denser and costs more" />
            <LSelect path="emitter.source" label="Launch from" options={[{ value: "edge", label: "Edges of the subject" }, { value: "all", label: "Everywhere" }, { value: "bright", label: "Bright areas" }, { value: "dark", label: "Dark areas" }]} />
          </Section>

          <Section title="Motion">
            <LP path="emitter.reach" label="Reach" hint="How far a particle travels in its life" />
            <LP path="emitter.speedVariation" label="Speed variation" />
            <LP path="emitter.drag" label="Easing" hint="Positive: starts fast, slows down. Negative: speeds up" />
            <LP path="emitter.wind.0" label="Wind X" /><LP path="emitter.wind.1" label="Wind Y" />
            {show.has("wind.2") && <LP path="emitter.wind.2" label="Wind Z" />}
            <LP path="emitter.gravity" label="Gravity" hint="Negative lifts the particles up" />
            <LP path="emitter.turbulence" label="Turbulence" hint="Coherent curling flow" />
            {show.has("turbulenceScale") && <LP path="emitter.turbulenceScale" label="Turbulence scale" />}
            <LP path="emitter.swirl" label="Swirl" fmt={deg} hint="How far the stream turns around the image centre during a particle's life" />
            <LP path="emitter.jitter" label="Birth scatter" />
          </Section>

          <Section title="Particles">
            <LP path="emitter.size" label="Size" />
            <LP path="emitter.sizeStart" label="Size at birth" /><LP path="emitter.sizeEnd" label="Size at the end" />
            <LP path="emitter.sizeVariation" label="Size variation" />
            <LP path="emitter.opacity" label="Opacity" />
            <LP path="emitter.fadeIn" label="Fade in" /><LP path="emitter.fadeOut" label="Fade out" hint="Share of the life spent vanishing" />
            <LP path="emitter.streak" label="Streak" hint="Stretches particles along their flight" />
            <LP path="emitter.twinkle" label="Twinkle" />
            <LP path="emitter.tintAmount" label="Tint" hint="Blend the particles towards a colour over their life" />
            {show.has("tint") && <LColor path="emitter.tint" label="Tint colour" />}
            <LSelect path="emitter.blend" label="Blend" options={[{ value: "layer", label: "Normal" }, { value: "additive", label: "Additive (light)" }]} />
            <p className="s3-hint">Emitted particles use this layer's colour mode, shape, glow and deformers.</p>
          </Section>
        </>
      )}
    </>
  );
}
