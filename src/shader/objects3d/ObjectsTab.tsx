import { RangeControl, ToggleRow } from "../controls";
import ParamControls from "./ParamControls";
import { resolveValues } from "./params";
import type { ObjectItem } from "./scene";
import { SHAPE_MAP } from "./shapes";
import { TRANSFORM_PARAMS, canFollow } from "./transform";
import type { ObjectSceneApi } from "./useObjectScene";

/** The object's own name, or its shape's, numbered when two would read the same. */
export function objectName(objects: readonly ObjectItem[], item: ObjectItem): string {
  if (item.name) return item.name;
  const alike = objects.filter((o) => !o.name && o.shape === item.shape);
  const shape = SHAPE_MAP[item.shape]?.name ?? item.shape;
  return alike.length > 1 ? `${shape} ${alike.indexOf(item) + 1}` : shape;
}

/** The scene's objects: what each is called, whether it shows or is locked, and where the selected one stands. */
export default function ObjectsTab({ api }: { api: ObjectSceneApi }) {
  const { scene, selected } = api;
  if (!selected) return <p className="field-help">The stage is empty. Tap + to add an object.</p>;
  const depth = (item: ObjectItem): number => {
    let at = item.parent, n = 0;
    while (at && n < 4) {
      at = scene.objects.find((o) => o.id === at)?.parent ?? "";
      n++;
    }
    return n;
  };

  return (
    <>
      <ul className="object-list">
        {scene.objects.map((item) => (
          <li key={item.id} className={`object-line ${item.id === selected.id ? "active" : ""} ${item.hidden ? "dim" : ""}`} style={{ marginLeft: depth(item) * 14 }}>
            <button type="button" className="object-name" aria-pressed={item.id === selected.id} onClick={() => api.select(item.id)}>
              <i style={{ background: item.tint }} />
              {objectName(scene.objects, item)}
            </button>
            <button type="button" className={`choice-button ${item.hidden ? "selected" : ""}`} aria-label={`${item.hidden ? "Show" : "Hide"} ${objectName(scene.objects, item)}`} onClick={() => api.flag(item.id, { hidden: !item.hidden })}>
              {item.hidden ? "Show" : "Hide"}
            </button>
            <button type="button" className={`choice-button ${item.locked ? "selected" : ""}`} aria-label={`${item.locked ? "Unlock" : "Lock"} ${objectName(scene.objects, item)}`} onClick={() => api.flag(item.id, { locked: !item.locked })}>
              {item.locked ? "Unlock" : "Lock"}
            </button>
          </li>
        ))}
      </ul>

      <label className="object-text">
        <span className="control-label">Name</span>
        <input type="text" maxLength={40} value={selected.name} placeholder={objectName(scene.objects, selected)} onChange={(e) => api.flag(selected.id, { name: e.target.value })} />
      </label>

      {selected.locked ? (
        <p className="object-note">Locked: it cannot be moved, edited or deleted until you unlock it.</p>
      ) : (
        <>
          <label className="object-select">
            <span className="control-label">Follows</span>
            <select value={selected.parent} onChange={(e) => api.setParent(e.target.value)}>
              <option value="">Nothing, it stands on its own</option>
              {scene.objects
                .filter((o) => o.id !== selected.id && !o.hidden && canFollow(scene.objects, selected.id, o.id))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {objectName(scene.objects, o)}
                  </option>
                ))}
            </select>
          </label>
          {selected.parent && <p className="object-note">It moves with its parent, and turning or stretching the parent swings it round.</p>}
          <RangeControl label="Size (all axes)" value={selected.size} min={0.3} max={2} step={0.01} display={`${Math.round(selected.size * 100)}%`} reset={1} editable onChange={(size) => api.patchSelected({ size })} />
          <ParamControls key={selected.id} params={TRANSFORM_PARAMS} values={resolveValues(TRANSFORM_PARAMS, selected.pose)} open={["Placement", "Position"]} onChange={api.setPose} />
          <button type="button" className="svg-upload-button secondary" disabled={!Object.keys(selected.pose).length && selected.size === 1} onClick={api.resetTransform}>
            Reset transform
          </button>
        </>
      )}

      <ToggleRow title="Snap to grid" description="Dragging and position sliders land on even steps" enabled={scene.snap} onChange={(snap) => api.patchScene({ snap })} />
      {scene.layout === "free" ? (
        <div className="choice-control">
          <span className="control-label">Align all objects</span>
          <div className="choice-grid">
            {([["row", "In a row"], ["column", "In a column"], ["spread-x", "Spread across"], ["spread-y", "Spread down"]] as const).map(([kind, label]) => (
              <button key={kind} type="button" className="choice-button" onClick={() => api.align(kind)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="object-note">Alignment works in the Free arrangement (World tab).</p>
      )}
    </>
  );
}
