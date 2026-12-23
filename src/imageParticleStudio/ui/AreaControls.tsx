/**
 * "Which part of the picture?": the shape picker and sliders of an effect's area. The same controls serve the particle emitter
 * (per layer) and directional dispersion (whole project). The picture itself is edited in AreaOverlay.
 */
import { bakeArea, encodePaint } from "../core/area";
import { COMPASS } from "../core/emitter";
import { AREA_GRID, AREA_SHAPES } from "../core/types";
import type { AreaMask, AreaShape } from "../core/types";
import { setIn } from "../state/ProjectStore";
import type { ProjectStore } from "../state/ProjectStore";
import { GP, LP, Segmented, Toggle } from "./controls";
import { useStudio } from "./context";
import type { AreaTarget } from "./context";

/** One edit to an effect's area. `options` decides which undo step it belongs to. */
export function writeArea(store: ProjectStore, target: AreaTarget, layerId: string, patch: Partial<AreaMask>, options: { key?: string; history?: boolean } = {}): void {
  if (target === "emitter") store.updateLayer(layerId, (l) => setIn(l, "emitter.area", { ...l.emitter.area, ...patch }), options);
  else store.update((p) => setIn(p, "environment.dispersion.area", { ...p.environment.dispersion.area, ...patch }), options);
}

const LABELS: Record<AreaShape, string> = { all: "Whole", side: "One side", circle: "Circle", paint: "Paint" };

const HINTS: Record<AreaShape, string> = {
  all: "The whole picture takes part.",
  side: "Particles leave from one side of the picture. The rest stays whole.",
  circle: "Particles leave from inside a circle you place on the picture.",
  paint: "Particles leave only from where you brush.",
};

const SIDES: { arrow: string; name: string; angle: number }[] = [
  { arrow: "←", name: "Left side", angle: COMPASS.left }, { arrow: "↖", name: "Top left", angle: COMPASS.upLeft }, { arrow: "↑", name: "Top", angle: COMPASS.up },
  { arrow: "↗", name: "Top right", angle: COMPASS.upRight }, { arrow: "→", name: "Right side", angle: COMPASS.right }, { arrow: "↘", name: "Bottom right", angle: COMPASS.downRight },
  { arrow: "↓", name: "Bottom", angle: COMPASS.down }, { arrow: "↙", name: "Bottom left", angle: COMPASS.downLeft },
];

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const degrees = (v: number): string => `${((Math.round((v * 180) / Math.PI) % 360) + 360) % 360}°`;

export function AreaControls({ target }: { target: AreaTarget }) {
  const { store, project, layer, runtime, areaEdit, setAreaEdit } = useStudio();
  const area = target === "emitter" ? layer?.emitter.area : project.environment.dispersion.area;
  if (!area) return null;
  const Slider = target === "emitter" ? LP : GP;
  const path = (field: keyof AreaMask): string => (target === "emitter" ? `emitter.area.${field}` : `environment.dispersion.area.${field}`);
  const write = (patch: Partial<AreaMask>): void => { store.breakCoalescing(); writeArea(store, target, layer?.id ?? "", patch); };
  const editing = areaEdit === target;

  const choose = (shape: AreaShape): void => {
    const patch: Partial<AreaMask> = { shape };
    if (shape === "paint" && !area.paint && (area.shape === "side" || area.shape === "circle")) {
      // Carry the current selection over to the brush, so it can be refined instead of started again.
      const aspect = (layer && runtime()?.renderer.layerAspect(layer.id)) || 1;
      patch.paint = encodePaint(bakeArea({ ...area, invert: false }, aspect, AREA_GRID));
    }
    if (target === "dispersion" && shape !== "all" && project.environment.dispersion.amount <= 0.001) {
      // Choosing where to disperse while dispersion is off would show nothing, so switch it on in the same step.
      store.breakCoalescing();
      store.update((p) => setIn(setIn(p, "environment.dispersion.amount", 0.75), "environment.dispersion.area", { ...p.environment.dispersion.area, ...patch }));
    } else write(patch);
    setAreaEdit(shape === "all" || !layer ? null : target);
  };

  return (
    <>
      <Segmented<AreaShape> value={area.shape} options={AREA_SHAPES.map((s) => ({ value: s, label: LABELS[s] }))} onChange={choose} />
      <p className="s3-hint">{HINTS[area.shape]}</p>

      {area.shape === "side" && (
        <>
          <div className="ips-sides" role="group" aria-label="Which side">
            {SIDES.map((s) => {
              const on = Math.abs(Math.atan2(Math.sin(area.angle - s.angle), Math.cos(area.angle - s.angle))) < 0.05;
              return <button key={s.name} type="button" title={s.name} aria-label={s.name} aria-pressed={on} className={on ? "on" : ""} onClick={() => write({ angle: s.angle })}>{s.arrow}</button>;
            })}
          </div>
          <Slider path={path("coverage")} label="How much of the picture" fmt={percent} />
          <Slider path={path("softness")} label="Soft edge" fmt={percent} />
          <Slider path={path("angle")} label="Side angle" fmt={degrees} />
        </>
      )}

      {area.shape === "circle" && (
        <>
          <Slider path={path("radius")} label="Circle size" />
          <Slider path={path("softness")} label="Soft edge" fmt={percent} />
          <Slider path={path("x")} label="Left ↔ right" />
          <Slider path={path("y")} label="Top ↔ bottom" />
        </>
      )}

      {area.shape === "paint" && (
        <div className="ips-row">
          <button type="button" className="s3-btn" disabled={!area.paint} onClick={() => write({ paint: "" })}>Clear paint</button>
          {!area.paint && !area.invert && <span className="s3-hint">Nothing painted yet.</span>}
        </div>
      )}

      {area.shape !== "all" && (
        <>
          <Toggle label="Everything except this area" value={area.invert} onChange={(v) => write({ invert: v })} />
          <button type="button" className={`s3-btn ips-area-edit${editing ? " on" : ""}`} disabled={!layer} onClick={() => setAreaEdit(editing ? null : target)}>
            {editing ? "✓ Done editing" : area.shape === "paint" ? "Paint on the picture" : "Adjust on the picture"}
          </button>
        </>
      )}
    </>
  );
}
