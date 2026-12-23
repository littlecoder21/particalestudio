/**
 * Directional dispersion (Environment tab): the picture breaks into dust towards one side. It can stand still, as a single
 * artwork, or loop for ever in one of three animation styles, and it can be limited to a part of the picture.
 */
import { COMPASS, wrapAngle } from "../core/emitter";
import { DISPERSE_STYLES } from "../core/types";
import type { DisperseStyle } from "../core/types";
import { setIn } from "../state/ProjectStore";
import { AreaControls } from "./AreaControls";
import { GN, GP, Section, Segmented, Toggle } from "./controls";
import { useStudio } from "./context";
import { DirectionDial, PAD } from "./EmissionTab";

const STYLE_INFO: Record<DisperseStyle, { label: string; hint: string }> = {
  flow: { label: "Flow", hint: "A steady stream: dust keeps leaving the picture and is reborn in its place." },
  gust: { label: "Gust", hint: "A front crosses the picture, blows the dust away, then the picture settles back." },
  breathe: { label: "Breathe", hint: "The area dissolves and re-forms, like slow breathing." },
};

const seconds = (v: number): string => `${v.toFixed(1)} s`;
const degrees = (v: number): string => `${Math.round((wrapAngle(v) * 180) / Math.PI) % 360}°`;

export function DispersionSection() {
  const { project, store, setGlobal, runtime } = useStudio();
  const d = project.environment.dispersion;
  const off = d.amount <= 0.001;

  const setAnimate = (animate: boolean): void => {
    store.breakCoalescing();
    store.update((p) => {
      const next = setIn(p, "environment.dispersion.animate", animate);
      return animate && p.environment.dispersion.amount <= 0.001 ? setIn(next, "environment.dispersion.amount", 0.75) : next;
    });
    // Start from the clean picture, so the break-up is seen building.
    if (animate) runtime()?.restart();
  };

  return (
    <Section title="Directional dispersion">
      <GP path="environment.dispersion.amount" label="Amount" />
      <Toggle label="Animate (endless)" value={d.animate} onChange={setAnimate} hint="The break-up moves for ever instead of standing still" />
      {off && <p className="s3-hint">Raise the amount, or switch the animation on, to break the picture into dust.</p>}

      {d.animate && (
        <>
          <Segmented<DisperseStyle> value={d.style} options={DISPERSE_STYLES.map((s) => ({ value: s, label: STYLE_INFO[s].label }))} onChange={(v) => setGlobal("environment.dispersion.style", v)} />
          <p className="s3-hint">{STYLE_INFO[d.style].hint}</p>
          <GP path="environment.dispersion.cycle" label={d.style === "flow" ? "Particle journey" : d.style === "gust" ? "Time between gusts" : "Breath length"} fmt={seconds} />
          {d.style !== "flow" && <GP path="environment.dispersion.wave" label="Wave travel" hint="How long the front takes to cross the picture" />}
          {d.style !== "breathe" && <Toggle label="Gather instead" value={d.gather} onChange={(v) => setGlobal("environment.dispersion.gather", v)} hint="Dust flies in and builds the picture" />}
          <GP path="environment.dispersion.delay" label="Start delay" fmt={seconds} hint="Seconds the picture stays clean" />
          <GP path="environment.dispersion.ramp" label="Build-up time" fmt={seconds} />
          <div className="ips-row">
            <button type="button" className="s3-btn" onClick={() => runtime()?.restart()}>Replay from clean picture</button>
          </div>
        </>
      )}

      <div className="ips-dialwrap">
        <DirectionDial angle={d.angle} spread={d.spread * 1.2} reach={d.distance} label="Dispersion direction" onAngle={(a) => setGlobal("environment.dispersion.angle", a)} />
        <div className="ips-pad" role="group" aria-label="Quick directions">
          {PAD.map((b) => {
            const key = b.key;
            if (key === "all") return <span key={b.title} />;
            const on = Math.abs(Math.atan2(Math.sin(d.angle - COMPASS[key]), Math.cos(d.angle - COMPASS[key]))) < 0.05;
            return <button key={b.title} type="button" title={b.title} aria-label={b.title} aria-pressed={on} className={on ? "on" : ""} onClick={() => setGlobal("environment.dispersion.angle", COMPASS[key])}>{b.label}</button>;
          })}
        </div>
      </div>
      <GP path="environment.dispersion.angle" label="Angle" fmt={degrees} />
      <GP path="environment.dispersion.spread" label="Spread" />
      <GP path="environment.dispersion.distance" label="Distance" />
      <GP path="environment.dispersion.fade" label="Fade" />
      {d.area.shape === "all" && <GP path="environment.dispersion.start" label="Start" hint="How far across the picture the break-up begins" />}
      <GN path="environment.dispersion.edgeBias" label="Edge bias" min={0} max={1} hint="How much the break-up follows the subject's edges" />
      <GN path="environment.dispersion.noise" label="Noise" min={0} max={1} />

      <h4 className="ips-subhead">Which part breaks up</h4>
      <AreaControls target="dispersion" />
    </Section>
  );
}
