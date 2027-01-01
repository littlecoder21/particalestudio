import { useEffect, useState } from "react";
import { LIBRARY_LIMIT, LOOK_PARTS, copyOf, emptyLibrary, readLibrary, wearLook, type Library, type LookPart } from "./library";
import { objectName } from "./ObjectsTab";
import { newId } from "./scene";
import type { ObjectSceneApi } from "./useObjectScene";

const STORAGE_KEY = "particle-studio-3d-library";

function load(): Library {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? readLibrary(JSON.parse(raw)) : emptyLibrary();
  } catch {
    return emptyLibrary();
  }
}

interface Entry {
  id: string;
  name: string;
}

interface ShelfProps<T extends Entry> {
  title: string;
  placeholder: string;
  entries: T[];
  use: string;
  canSave: boolean;
  onSave: (name: string) => void;
  onUse: (entry: T) => void;
  onChange: (entries: T[]) => void;
}

/** One saved list: name and save at the top, then use, copy or delete each entry. */
function Shelf<T extends Entry>({ title, placeholder, entries, use, canSave, onSave, onUse, onChange }: ShelfProps<T>) {
  const [name, setName] = useState("");
  const full = entries.length >= LIBRARY_LIMIT;
  return (
    <section className="saved-shelf">
      <span className="control-label">{title}</span>
      <form
        className="saved-add"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(name.trim() || placeholder);
          setName("");
        }}
      >
        <div className="object-text">
          <input type="text" maxLength={40} value={name} placeholder={placeholder} aria-label={`Name for ${title.toLowerCase()}`} onChange={(e) => setName(e.target.value)} />
        </div>
        <button type="submit" className="choice-button" disabled={!canSave || full}>
          Save
        </button>
      </form>
      {full && <p className="object-note">This shelf holds {LIBRARY_LIMIT}. Delete one to save another.</p>}
      <ul className="object-list">
        {entries.map((entry) => (
          <li key={entry.id} className="object-line">
            <span className="object-name">{entry.name}</span>
            <button type="button" className="choice-button" aria-label={`${use} ${entry.name}`} onClick={() => onUse(entry)}>
              {use}
            </button>
            <button type="button" className="choice-button" aria-label={`Duplicate ${entry.name}`} disabled={full} onClick={() => onChange([...entries, { ...copyOf(entry), id: newId(), name: `${entry.name} copy`.slice(0, 40) }])}>
              Copy
            </button>
            <button type="button" className="choice-button" aria-label={`Delete ${entry.name}`} onClick={() => onChange(entries.filter((e) => e.id !== entry.id))}>
              ✕
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Looks, lighting and scenes kept for later, in this browser. */
export default function SavedTab({ api, showToast }: { api: ObjectSceneApi; showToast: (message: string) => void }) {
  const { scene, selected } = api;
  const [library, setLibrary] = useState<Library>(load);
  const [part, setPart] = useState<LookPart>("all");

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    } catch {
      showToast("This browser has no room to keep that — delete something saved first");
    }
  }, [library, showToast]);

  return (
    <>
      <div className="choice-control">
        <span className="control-label">When a look is applied, take</span>
        <div className="choice-grid">
          {LOOK_PARTS.map(([id, label]) => (
            <button key={id} type="button" className={`choice-button ${id === part ? "selected" : ""}`} aria-pressed={id === part} onClick={() => setPart(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Shelf
        title="Object looks"
        placeholder={selected ? `${objectName(scene.objects, selected)} look` : "Look"}
        entries={library.looks}
        use="Apply"
        canSave={!!selected}
        onSave={(name) => selected && setLibrary((l) => ({ ...l, looks: [...l.looks, { id: newId(), name, item: copyOf(selected) }] }))}
        onUse={(look) => {
          if (!selected) return;
          if (selected.locked) return showToast("Unlock the object first");
          api.patchSelected(wearLook(selected, look.item, part));
        }}
        onChange={(looks) => setLibrary((l) => ({ ...l, looks }))}
      />
      <Shelf
        title="Lighting"
        placeholder="My lighting"
        entries={library.lights}
        use="Apply"
        canSave
        onSave={(name) => setLibrary((l) => ({ ...l, lights: [...l.lights, { id: newId(), name, values: copyOf(scene.lights) }] }))}
        onUse={(saved) => api.patchScene({ lights: copyOf(saved.values) })}
        onChange={(lights) => setLibrary((l) => ({ ...l, lights }))}
      />
      <Shelf
        title="Whole scenes"
        placeholder="My scene"
        entries={library.scenes}
        use="Load"
        canSave
        onSave={(name) => setLibrary((l) => ({ ...l, scenes: [...l.scenes, { id: newId(), name, scene: copyOf(scene) }] }))}
        onUse={(saved) => {
          api.loadScene(copyOf(saved.scene));
          showToast(`Loaded “${saved.name}” — Undo brings the last one back`);
        }}
        onChange={(scenes) => setLibrary((l) => ({ ...l, scenes }))}
      />
    </>
  );
}
