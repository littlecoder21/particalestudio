import ParamControls from "./ParamControls";
import { MAX_MODIFIERS, MODIFIERS, MODIFIER_PRESETS, MODIFIER_TYPES, modifierValues, newModifier, type Modifier, type ModifierType } from "./modifiers";
import { cleanOverrides } from "./params";

interface ModifierPanelProps {
  mods: Modifier[];
  onChange: (mods: Modifier[]) => void;
}

/** The stack of one object: applied from the top down. */
export default function ModifierPanel({ mods, onChange }: ModifierPanelProps) {
  const room = mods.length < MAX_MODIFIERS;
  const set = (id: string, next: Partial<Modifier>) => onChange(mods.map((m) => (m.id === id ? { ...m, ...next } : m)));
  const move = (from: number, to: number) => {
    const list = [...mods];
    list.splice(to, 0, ...list.splice(from, 1));
    onChange(list);
  };

  return (
    <>
      <label className="object-select">
        <span className="control-label">Add a modifier</span>
        <select value="" disabled={!room} onChange={(e) => e.target.value && onChange([...mods, newModifier(e.target.value as ModifierType)])}>
          <option value="">{room ? "Choose…" : `The stack holds ${MAX_MODIFIERS}`}</option>
          {MODIFIER_TYPES.map((type) => (
            <option key={type} value={type}>
              {MODIFIERS[type].name}
            </option>
          ))}
        </select>
      </label>
      <label className="object-select">
        <span className="control-label">Or start from a ready-made stack</span>
        <select
          value=""
          onChange={(e) => {
            const preset = MODIFIER_PRESETS.find((p) => p.name === e.target.value);
            if (preset) onChange(preset.stack.map(([type, values]) => newModifier(type, values)));
          }}
        >
          <option value="">Choose…</option>
          {MODIFIER_PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </label>

      {!mods.length && <p className="object-note">Modifiers reshape the object one after another, from the top of the list down.</p>}

      {mods.map((mod, i) => {
        const def = MODIFIERS[mod.type];
        return (
          <section key={mod.id} className={`modifier-card ${mod.on ? "" : "off"}`} aria-label={def.name}>
            <header>
              <label>
                <input type="checkbox" checked={mod.on} onChange={(e) => set(mod.id, { on: e.target.checked })} />
                <b>
                  {i + 1}. {def.name}
                </b>
              </label>
              <span className="object-row">
                <button type="button" className="choice-button" aria-label={`Move ${def.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                  ↑
                </button>
                <button type="button" className="choice-button" aria-label={`Move ${def.name} down`} disabled={i === mods.length - 1} onClick={() => move(i, i + 1)}>
                  ↓
                </button>
              </span>
            </header>
            <p className="object-note">{def.hint}</p>
            <ParamControls
              flat
              params={def.parameters}
              values={modifierValues(mod)}
              onChange={(id, value) => set(mod.id, { values: cleanOverrides(def.parameters, { ...mod.values, [id]: value }) })}
            />
            <div className="object-row">
              <button type="button" className="choice-button" disabled={!Object.keys(mod.values).length} onClick={() => set(mod.id, { values: {} })}>
                Reset
              </button>
              <button
                type="button"
                className="choice-button"
                disabled={!room}
                onClick={() => onChange([...mods.slice(0, i + 1), newModifier(mod.type, mod.values), ...mods.slice(i + 1)])}
              >
                Duplicate
              </button>
              <button type="button" className="choice-button" onClick={() => onChange(mods.filter((m) => m.id !== mod.id))}>
                Delete
              </button>
            </div>
          </section>
        );
      })}
    </>
  );
}
