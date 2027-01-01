import { useState, type CSSProperties } from "react";
import { ColorField, RangeControl, SubTabs, ToggleRow } from "../controls";
import { PRESET_GROUPS, SHADER_PRESETS } from "../presets";
import { presetThumbKey } from "../thumbs";
import type { ShaderPreset } from "../types";
import { useThumb } from "../useThumb";
import { cleanGeometry, geometryParams, geometryValues } from "./geometry";
import { LAMP_GROUPS, LIGHT_PARAMS, LIGHT_PRESETS, WORLD_GROUPS, cleanLights, presetOf } from "./lights";
import { KINDS, MAPPINGS, MAPPING_LABELS, MATERIALS, MATERIAL_MAP, type Mapping } from "./materials";
import ModifierPanel from "./ModifierPanel";
import ObjectsTab, { objectName } from "./ObjectsTab";
import ParamControls from "./ParamControls";
import { resolveValues } from "./params";
import SavedTab from "./SavedTab";
import { BACKDROPS, CURRENT_SKIN, LAYOUTS, MAX_OBJECTS, NO_SKIN, type ObjectItem } from "./scene";
import { useShapeThumb } from "./shapeThumbs";
import { SHAPES, SHAPE_GROUPS, SHAPE_MAP, type ShapeGroup } from "./shapes";
import { TEXTURE_PARAMS, cleanSurface, cleanTexture, surfaceParams, textureParams } from "./surface";
import type { ObjectSceneApi } from "./useObjectScene";

export type PanelTab = "shape" | "geometry" | "modifiers" | "material" | "skin" | "objects" | "lights" | "scene" | "saved";

const percent = (v: number): string => `${Math.round(v * 100)}%`;
const LAMPS = LIGHT_PARAMS.filter((p) => LAMP_GROUPS.includes(p.group));
const WORLD = LIGHT_PARAMS.filter((p) => WORLD_GROUPS.includes(p.group));
/** tabs that edit the selected object, and so have nothing to show without one */
const PER_OBJECT: PanelTab[] = ["shape", "geometry", "modifiers", "material", "skin"];

function Chips<T extends string>({ value, items, onPick, label }: { value: T; items: readonly (readonly [T, string])[]; onPick: (id: T) => void; label: string }) {
  return (
    <div className="choice-control">
      <span className="control-label">{label}</span>
      <div className="choice-grid">
        {items.map(([id, name]) => (
          <button key={id} type="button" className={`choice-button ${id === value ? "selected" : ""}`} aria-pressed={id === value} onClick={() => onPick(id)}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function ShapeButton({ id, name, active, onPick }: { id: string; name: string; active: boolean; onPick: () => void }) {
  const thumb = useShapeThumb(id);
  return (
    <button type="button" className={`shape-card ${active ? "active" : ""}`} aria-pressed={active} onClick={onPick}>
      <span className="shape-art">{thumb ? <img src={thumb} alt="" draggable={false} /> : null}</span>
      <span>{name}</span>
    </button>
  );
}

function ObjectChip({ item, name, active, onPick }: { item: ObjectItem; name: string; active: boolean; onPick: () => void }) {
  const thumb = useShapeThumb(item.shape);
  const label = `${name}, ${MATERIAL_MAP[item.material]?.name ?? item.material}${item.hidden ? ", hidden" : ""}${item.locked ? ", locked" : ""}`;
  return (
    <button type="button" className={`object-chip ${active ? "active" : ""} ${item.hidden ? "dim" : ""} ${item.locked ? "locked" : ""}`} aria-pressed={active} aria-label={label} title={label} onClick={onPick}>
      {thumb ? <img src={thumb} alt="" draggable={false} /> : null}
      <i style={{ background: item.tint }} />
    </button>
  );
}

function SkinCard({ preset, active, onPick }: { preset: ShaderPreset; active: boolean; onPick: () => void }) {
  const thumb = useThumb(presetThumbKey(preset.name));
  const fill = { background: `linear-gradient(135deg, ${preset.project.palette.join(", ")})` } as CSSProperties;
  return (
    <button type="button" className={`preset-card ${active ? "active" : ""}`} aria-pressed={active} onClick={onPick} title={preset.tag}>
      <span className="preset-swatch" style={thumb ? undefined : fill}>
        {thumb ? <img src={thumb} alt="" draggable={false} loading="lazy" /> : null}
      </span>
      <span className="preset-name">{preset.name}</span>
    </button>
  );
}

interface ObjectPanelProps {
  api: ObjectSceneApi;
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  customPresets: ShaderPreset[];
  currentName: string;
  onKick: () => void;
  onEditShader: () => void;
  showToast: (message: string) => void;
}

export default function ObjectPanel({ api, tab, onTab, customPresets, currentName, onKick, onEditShader, showToast }: ObjectPanelProps) {
  const { scene, selected } = api;
  const [group, setGroup] = useState<"All" | ShapeGroup>("All");
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState<string>(PRESET_GROUPS[0] ?? "All");

  const lightValues = resolveValues(LIGHT_PARAMS, scene.lights);
  const setLight = (id: string, value: number | boolean | string) => api.patchScene({ lights: cleanLights({ ...scene.lights, [id]: value }) });

  const locked = !!selected?.locked;
  const full = () => showToast(`A scene holds ${MAX_OBJECTS} objects — delete one first`);
  const term = query.trim().toLowerCase();
  const pool = shelf === "Mine" ? customPresets : SHADER_PRESETS;
  const skins = pool.filter((p) => (term ? `${p.name} ${p.tag}`.toLowerCase().includes(term) : shelf === "Mine" || shelf === "All" || p.group === shelf));

  const skinPicker = (value: string, onPick: (skin: string) => void, allowNone: boolean) => (
    <>
      <div className="skin-quick">
        {allowNone && (
          <button type="button" className={`choice-button ${value === NO_SKIN ? "selected" : ""}`} aria-pressed={value === NO_SKIN} onClick={() => onPick(NO_SKIN)}>
            No skin
          </button>
        )}
        <button type="button" className={`choice-button ${value === CURRENT_SKIN ? "selected" : ""}`} aria-pressed={value === CURRENT_SKIN} onClick={() => onPick(CURRENT_SKIN)}>
          My current shader
        </button>
        <button type="button" className="text-action" onClick={onEditShader}>
          Edit “{currentName}” →
        </button>
      </div>
      <label className="preset-search">
        <input type="search" value={query} placeholder={`Search ${SHADER_PRESETS.length} presets`} aria-label="Search skins" onChange={(e) => setQuery(e.target.value)} />
        <small>{skins.length}</small>
      </label>
      <div className="family-row skin-shelves">
        {["All", ...(customPresets.length ? ["Mine"] : []), ...PRESET_GROUPS].map((name) => (
          <button key={name} type="button" className={`family-chip small ${name === shelf ? "active" : ""}`} onClick={() => setShelf(name)}>
            {name}
          </button>
        ))}
      </div>
      <div className="preset-grid">
        {skins.map((preset) => (
          <SkinCard key={preset.name} preset={preset} active={value === preset.name} onPick={() => onPick(preset.name)} />
        ))}
      </div>
    </>
  );

  return (
    <div className="object-panel">
      <div className="object-bar">
        <div className="object-chips">
          {scene.objects.map((item) => (
            <ObjectChip key={item.id} item={item} name={objectName(scene.objects, item)} active={item.id === selected?.id} onPick={() => api.select(item.id)} />
          ))}
          <button type="button" className="object-chip add" aria-label="Add object" title="Add object" onClick={() => !api.add() && full()}>
            +
          </button>
        </div>
        <div className="object-actions">
          <button type="button" className="choice-button" disabled={!api.canUndo} onClick={api.undo}>
            Undo
          </button>
          <button type="button" className="choice-button" disabled={!api.canRedo} onClick={api.redo}>
            Redo
          </button>
          <button type="button" className="choice-button" disabled={!selected} onClick={() => !api.duplicate() && full()}>
            Duplicate
          </button>
          <button type="button" className="choice-button" disabled={!selected || selected.locked} onClick={api.remove}>
            Delete
          </button>
          <button type="button" className="choice-button" onClick={api.shuffle}>
            Shuffle
          </button>
          <button type="button" className="choice-button" onClick={onKick}>
            Shake
          </button>
        </div>
      </div>

      <SubTabs
        label="3D builder"
        value={tab}
        onChange={onTab}
        tabs={[
          { id: "shape", label: "Shape" },
          { id: "geometry", label: "Geometry" },
          { id: "modifiers", label: "Modifiers" },
          { id: "material", label: "Material" },
          { id: "skin", label: "Skin" },
          { id: "objects", label: "Objects" },
          { id: "lights", label: "Lights" },
          { id: "scene", label: "World" },
          { id: "saved", label: "Saved" },
        ]}
      />

      {!selected && PER_OBJECT.includes(tab) && <p className="field-help">The stage is empty. Tap + to add an object.</p>}
      {locked && PER_OBJECT.includes(tab) && (
        <div className="object-row">
          <p className="object-note">This object is locked.</p>
          <button type="button" className="choice-button" onClick={() => api.flag(selected!.id, { locked: false })}>
            Unlock
          </button>
        </div>
      )}
      {tab === "objects" && <ObjectsTab api={api} />}
      {tab === "saved" && <SavedTab api={api} showToast={showToast} />}

      {tab === "shape" && selected && !locked && (
        <>
          <div className="family-row">
            {(["All", ...SHAPE_GROUPS] as const).map((name) => (
              <button key={name} type="button" className={`family-chip small ${name === group ? "active" : ""}`} onClick={() => setGroup(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="shape-grid">
            {SHAPES.filter((s) => group === "All" || s.group === group).map((s) => (
              <ShapeButton key={s.id} id={s.id} name={s.name} active={s.id === selected.shape} onPick={() => s.id !== selected.shape && api.patchSelected({ shape: s.id, geo: {} })} />
            ))}
          </div>
          <RangeControl label="Size" value={selected.size} min={0.3} max={2} step={0.01} display={percent(selected.size)} reset={1} onChange={(size) => api.patchSelected({ size })} />
        </>
      )}

      {tab === "geometry" && selected && !locked && (
        <>
          <div className="object-row">
            <span className="control-label">{SHAPE_MAP[selected.shape]?.name}</span>
            <button type="button" className="choice-button" disabled={!Object.keys(selected.geo).length} onClick={() => api.patchSelected({ geo: {} })}>
              Reset geometry
            </button>
          </div>
          <ParamControls
            key={selected.shape}
            params={geometryParams(selected.shape)}
            values={geometryValues(selected.shape, selected.geo)}
            open={["Dimensions", "Shape"]}
            onChange={(id, value) => api.patchSelected({ geo: cleanGeometry(selected.shape, { ...selected.geo, [id]: value }) })}
          />
        </>
      )}

      {tab === "modifiers" && selected && !locked && <ModifierPanel mods={selected.mods} onChange={(mods) => api.patchSelected({ mods })} />}

      {tab === "material" && selected && !locked && (
        <>
          <div className="material-grid">
            {MATERIALS.map((m) => (
              <button key={m.id} type="button" className={`material-card ${m.id === selected.material ? "active" : ""}`} aria-pressed={m.id === selected.material} onClick={() => api.setMaterial(m.id)}>
                <i style={{ background: `radial-gradient(circle at 32% 28%, #fff 0 4%, ${m.swatch[0]} 24%, ${m.swatch[1]} 78%)` }} />
                <span>{m.name}</span>
              </button>
            ))}
          </div>
          {(() => {
            const def = MATERIAL_MAP[selected.material] ?? MATERIALS[0]!;
            const kind = KINDS[def.kind];
            const extra = surfaceParams(def);
            const moved = Object.keys(selected.surface).length > 0 || selected.tint !== def.tint || selected.params.some((v, i) => v !== def.params[i]);
            return (
              <>
                <div className="object-row">
                  <span className="control-label">{def.name}</span>
                  <button type="button" className="choice-button" disabled={!moved} onClick={() => api.setMaterial(def.id)}>
                    Reset material
                  </button>
                </div>
                <ColorField label="Base colour" value={selected.tint} onChange={(tint) => api.patchSelected({ tint })} />
                {kind.labels.map((label, i) => (
                  <RangeControl
                    key={`${def.id}-${label}`}
                    label={label}
                    value={selected.params[i]!}
                    min={0}
                    max={1}
                    step={0.01}
                    display={kind.readouts?.[i]?.(selected.params[i]!) ?? percent(selected.params[i]!)}
                    reset={def.params[i]}
                    onChange={(value) => {
                      const params: ObjectItem["params"] = [...selected.params];
                      params[i] = value;
                      api.patchSelected({ params });
                    }}
                  />
                ))}
                <ParamControls
                  key={def.id}
                  params={extra}
                  values={resolveValues(extra, selected.surface)}
                  onChange={(id, value) => api.patchSelected({ surface: cleanSurface(def, { ...selected.surface, [id]: value }) })}
                />
              </>
            );
          })()}
        </>
      )}

      {tab === "skin" && selected && !locked && (
        <>
          {selected.skin !== NO_SKIN && (
            <>
              <Chips<Mapping>
                label="How the shader sits on the object"
                value={selected.mapping}
                items={MAPPINGS.filter((m) => MATERIAL_MAP[selected.material]?.kind !== "hologram" || m === "wrap" || m === "front").map((m) => [m, MAPPING_LABELS[m]] as const)}
                onPick={(mapping) => api.patchSelected({ mapping })}
              />
              <RangeControl label="Skin strength" value={selected.mix} min={0} max={1} step={0.01} display={percent(selected.mix)} reset={0.9} onChange={(mix) => api.patchSelected({ mix })} />
              <RangeControl label="Skin zoom" value={selected.skinScale} min={0.2} max={3} step={0.01} reset={1} onChange={(skinScale) => api.patchSelected({ skinScale })} />
              <ParamControls
                flat
                params={textureParams(selected.mapping)}
                values={resolveValues(TEXTURE_PARAMS, selected.tex)}
                onChange={(id, value) => api.patchSelected({ tex: cleanTexture({ ...selected.tex, [id]: value }) })}
              />
            </>
          )}
          {skinPicker(selected.skin, (skin) => api.patchSelected({ skin }), true)}
        </>
      )}

      {tab === "lights" && (
        <>
          <Chips
            label="Lighting set-up"
            value={presetOf(scene.lights)}
            items={LIGHT_PRESETS.map((p) => [p.id, p.name] as const)}
            onPick={(id) => api.patchScene({ lights: { ...LIGHT_PRESETS.find((p) => p.id === id)!.values } })}
          />
          <ParamControls params={LAMPS} values={lightValues} open={["Key light"]} onChange={setLight} />
          <button type="button" className="svg-upload-button secondary" disabled={!Object.keys(scene.lights).length} onClick={() => api.patchScene({ lights: {} })}>
            Reset lights and environment
          </button>
        </>
      )}

      {tab === "scene" && (
        <>
          <Chips label="Arrangement" value={scene.layout} items={LAYOUTS} onPick={(layout) => api.patchScene({ layout })} />
          <Chips label="Backdrop" value={scene.backdrop} items={BACKDROPS} onPick={(backdrop) => api.patchScene({ backdrop })} />
          {scene.backdrop !== "none" && scene.backdrop !== "shader" && (
            <ColorField label="Background colour" value={scene.background} onChange={(background) => api.patchScene({ background })} />
          )}
          {scene.backdrop === "text" && (
            <label className="object-headline">
              <span className="control-label">Headline behind the objects</span>
              <textarea rows={2} maxLength={80} value={scene.text} onChange={(e) => api.patchScene({ text: e.target.value })} />
            </label>
          )}
          {scene.backdrop === "none" && <p className="field-help">A gradient and a floor need a backdrop: pick one above to see them.</p>}
          <ParamControls params={WORLD} values={lightValues} onChange={setLight} />
          <RangeControl label="Spin" value={scene.spin} min={0} max={3} step={0.05} reset={1} onChange={(spin) => api.patchScene({ spin })} />
          <RangeControl label="Float" value={scene.float} min={0} max={3} step={0.05} reset={1} onChange={(float) => api.patchScene({ float })} />
          <ToggleRow title="Collisions" description="Objects bump into each other" enabled={scene.collide} onChange={(collide) => api.patchScene({ collide })} />
          <button type="button" className="svg-upload-button secondary" onClick={api.reset}>
            Start over with the sample scene
          </button>
          {scene.backdrop === "shader" && (
            <>
              <span className="control-label">Backdrop shader</span>
              {skinPicker(scene.backdropSkin, (backdropSkin) => api.patchScene({ backdropSkin }), false)}
            </>
          )}
        </>
      )}
    </div>
  );
}
