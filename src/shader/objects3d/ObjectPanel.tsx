import { useState, type CSSProperties } from "react";
import { ColorField, RangeControl, SubTabs, ToggleRow } from "../controls";
import { PRESET_GROUPS, SHADER_PRESETS } from "../presets";
import { presetThumbKey } from "../thumbs";
import type { ShaderPreset } from "../types";
import { useThumb } from "../useThumb";
import { KINDS, MAPPINGS, MAPPING_LABELS, MATERIALS, MATERIAL_MAP, type Mapping } from "./materials";
import { BACKDROPS, CURRENT_SKIN, LAYOUTS, MAX_OBJECTS, NO_SKIN, type ObjectItem } from "./scene";
import { useShapeThumb } from "./shapeThumbs";
import { SHAPES, SHAPE_GROUPS, SHAPE_MAP, type ShapeGroup } from "./shapes";
import type { ObjectSceneApi } from "./useObjectScene";

export type PanelTab = "shape" | "material" | "skin" | "scene";

const percent = (v: number): string => `${Math.round(v * 100)}%`;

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

function ObjectChip({ item, active, onPick }: { item: ObjectItem; active: boolean; onPick: () => void }) {
  const thumb = useShapeThumb(item.shape);
  const label = `${SHAPE_MAP[item.shape]?.name ?? item.shape}, ${MATERIAL_MAP[item.material]?.name ?? item.material}`;
  return (
    <button type="button" className={`object-chip ${active ? "active" : ""}`} aria-pressed={active} aria-label={label} title={label} onClick={onPick}>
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
            <ObjectChip key={item.id} item={item} active={item.id === selected?.id} onPick={() => api.select(item.id)} />
          ))}
          <button type="button" className="object-chip add" aria-label="Add object" title="Add object" onClick={() => !api.add() && full()}>
            +
          </button>
        </div>
        <div className="object-actions">
          <button type="button" className="choice-button" disabled={!selected} onClick={() => !api.duplicate() && full()}>
            Duplicate
          </button>
          <button type="button" className="choice-button" disabled={!selected} onClick={api.remove}>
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
          { id: "material", label: "Material" },
          { id: "skin", label: "Skin" },
          { id: "scene", label: "Scene" },
        ]}
      />

      {!selected && tab !== "scene" && <p className="field-help">The stage is empty. Tap + to add an object.</p>}

      {tab === "shape" && selected && (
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
              <ShapeButton key={s.id} id={s.id} name={s.name} active={s.id === selected.shape} onPick={() => api.patchSelected({ shape: s.id })} />
            ))}
          </div>
          <RangeControl label="Size" value={selected.size} min={0.3} max={2} step={0.01} display={percent(selected.size)} reset={1} onChange={(size) => api.patchSelected({ size })} />
        </>
      )}

      {tab === "material" && selected && (
        <>
          <div className="material-grid">
            {MATERIALS.map((m) => (
              <button key={m.id} type="button" className={`material-card ${m.id === selected.material ? "active" : ""}`} aria-pressed={m.id === selected.material} onClick={() => api.setMaterial(m.id)}>
                <i style={{ background: `radial-gradient(circle at 32% 28%, #fff 0 4%, ${m.swatch[0]} 24%, ${m.swatch[1]} 78%)` }} />
                <span>{m.name}</span>
              </button>
            ))}
          </div>
          <ColorField label="Colour" value={selected.tint} onChange={(tint) => api.patchSelected({ tint })} />
          {(() => {
            const def = MATERIAL_MAP[selected.material] ?? MATERIALS[0]!;
            return KINDS[def.kind].labels.map((label, i) => (
              <RangeControl
                key={label}
                label={label}
                value={selected.params[i]!}
                min={0}
                max={1}
                step={0.01}
                display={percent(selected.params[i]!)}
                reset={def.params[i]}
                onChange={(value) => {
                  const params: ObjectItem["params"] = [...selected.params];
                  params[i] = value;
                  api.patchSelected({ params });
                }}
              />
            ));
          })()}
        </>
      )}

      {tab === "skin" && selected && (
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
            </>
          )}
          {skinPicker(selected.skin, (skin) => api.patchSelected({ skin }), true)}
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
