import { useMemo, useState } from "react";
import { BUILTIN_PRESETS, PRESET_CATEGORIES } from "../presets/builtin";
import type { Preset, PresetCategory } from "../presets/presetTypes";

interface Props {
  custom: Preset[];
  activeId: string;
  onApply: (preset: Preset) => void;
  onSave: (name: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  disabled?: boolean;
}

export function PresetBrowser({ custom, activeId, onApply, onSave, onDelete, onClose, disabled }: Props) {
  const [category, setCategory] = useState<PresetCategory | "All">("All");
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const all = useMemo(() => [...BUILTIN_PRESETS, ...custom], [custom]);
  const q = query.trim().toLowerCase();
  const shown = all.filter((p) => (category === "All" || p.category === category) && (!q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q)));
  return (
    <div className="ips-modal" role="dialog" aria-modal="true" aria-label="Presets" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ips-modal-card ips-presets">
        <header><h2>Presets <small>{BUILTIN_PRESETS.length} built in · {custom.length} yours</small></h2><button type="button" className="s3-x" onClick={onClose} aria-label="Close">×</button></header>
        <div className="ips-preset-tools">
          <input type="search" className="ips-input" placeholder="Search presets…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search presets" />
          <div className="s3-chips" role="tablist">
            {(["All", ...PRESET_CATEGORIES.filter((c) => c !== "Custom" || custom.length > 0)] as const).map((c) => (
              <button key={c} type="button" role="tab" aria-selected={category === c} className={`ips-chip${category === c ? " on" : ""}`} onClick={() => setCategory(c)}>{c}</button>
            ))}
          </div>
        </div>
        <div className="ips-preset-grid">
          {shown.map((p) => (
            <div key={p.id} className={`ips-preset${p.id === activeId ? " on" : ""}`}>
              <button type="button" className="ips-preset-main" disabled={disabled} onClick={() => onApply(p)} title={p.description}>
                <span className="ips-swatch-bar" style={{ background: `linear-gradient(120deg, ${p.swatch[0]}, ${p.swatch[1]})` }} />
                <b>{p.name}</b>
                <small>{p.category}{p.patch.timeline || p.patch.environment?.dispersion?.animate ? " · animated" : ""}{p.patch.mode === "3d" ? " · 3D" : ""}</small>
                <span>{p.description}</span>
              </button>
              {p.custom && <button type="button" className="s3-x ips-preset-del" onClick={() => onDelete(p.id)} aria-label={`Delete ${p.name}`}>×</button>}
            </div>
          ))}
          {shown.length === 0 && <p className="s3-hint">No presets match.</p>}
        </div>
        <footer className="ips-preset-save">
          <input className="ips-input" value={name} maxLength={60} placeholder="Name for the current look…" onChange={(e) => setName(e.target.value)} aria-label="Preset name" />
          <button type="button" className="s3-btn" disabled={disabled} onClick={() => { onSave(name); setName(""); }}>Save current look as preset</button>
          <small>Presets restyle the selected layer and the scene. Your images, position, count and seed are kept.</small>
        </footer>
      </div>
    </div>
  );
}
