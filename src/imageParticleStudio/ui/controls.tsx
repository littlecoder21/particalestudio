/** Inspector building blocks. Numeric ranges come from the parameter registry, so the UI and the engine share one source of truth. */
import type { ReactNode } from "react";
import { Range, Toggle, Select, Segmented, TextField, Section, Vec3Input } from "../../studio3d/controls3d";
import { deformerParam, forceParam, globalParam, layerParam } from "../core/params";
import type { ParamDef } from "../core/params";
import type { Deformer, ForceField } from "../core/types";
import { getIn, setIn } from "../state/ProjectStore";
import { useStudio } from "./context";

export { Range, Toggle, Select, Segmented, TextField, Section, Vec3Input };

const fmtOf = (def: ParamDef): ((v: number) => string) | undefined => (Math.abs(def.max) >= 100000 ? (v) => Math.round(v).toLocaleString("en-US") : undefined);

/** A slider bound to a registered layer parameter ("appearance.size"). */
export function LP({ path, label, hint, fmt }: { path: string; label?: string; hint?: string; fmt?: (v: number) => string }) {
  const { layer, setLayer } = useStudio();
  const def = layerParam(path);
  const value = layer ? getIn(layer, path) : undefined;
  if (!def || typeof value !== "number") return null;
  return <Range label={label ?? def.label} value={value} min={def.min} max={def.max} step={def.step} hint={hint} fmt={fmt ?? fmtOf(def)} onChange={(v) => setLayer(path, v)} />;
}

/** A slider bound to a registered project-wide parameter ("environment.bloom"). */
export function GP({ path, label, hint, fmt }: { path: string; label?: string; hint?: string; fmt?: (v: number) => string }) {
  const { project, setGlobal } = useStudio();
  const def = globalParam(path);
  const value = getIn(project, path);
  if (!def || typeof value !== "number") return null;
  return <Range label={label ?? def.label} value={value} min={def.min} max={def.max} step={def.step} hint={hint} fmt={fmt ?? fmtOf(def)} onChange={(v) => setGlobal(path, v)} />;
}

/** Layer toggle / select / colour helpers. */
export function LToggle({ path, label, hint }: { path: string; label: string; hint?: string }) {
  const { layer, setLayer } = useStudio();
  const value = layer ? getIn(layer, path) : undefined;
  if (typeof value !== "boolean") return null;
  return <Toggle label={label} value={value} hint={hint} onChange={(v) => setLayer(path, v)} />;
}

export function LSelect<T extends string>({ path, label, options, hint }: { path: string; label: string; options: readonly T[] | { value: T; label: string }[]; hint?: string }) {
  const { layer, setLayer } = useStudio();
  const value = layer ? getIn(layer, path) : undefined;
  if (typeof value !== "string") return null;
  return <Select label={label} value={value as T} hint={hint} options={normalizeOptions(options)} onChange={(v) => setLayer(path, v)} />;
}

export function GToggle({ path, label, hint }: { path: string; label: string; hint?: string }) {
  const { project, setGlobal } = useStudio();
  const value = getIn(project, path);
  if (typeof value !== "boolean") return null;
  return <Toggle label={label} value={value} hint={hint} onChange={(v) => setGlobal(path, v)} />;
}

export function GSelect<T extends string>({ path, label, options, hint }: { path: string; label: string; options: readonly T[] | { value: T; label: string }[]; hint?: string }) {
  const { project, setGlobal } = useStudio();
  const value = getIn(project, path);
  if (typeof value !== "string") return null;
  return <Select label={label} value={value as T} hint={hint} options={normalizeOptions(options)} onChange={(v) => setGlobal(path, v)} />;
}

export function GColor({ path, label }: { path: string; label: string }) {
  const { project, setGlobal } = useStudio();
  const value = getIn(project, path);
  if (typeof value !== "string") return null;
  return <ColorField label={label} value={value} onChange={(v) => setGlobal(path, v)} />;
}

export function LColor({ path, label }: { path: string; label: string }) {
  const { layer, setLayer } = useStudio();
  const value = layer ? getIn(layer, path) : undefined;
  if (typeof value !== "string") return null;
  return <ColorField label={label} value={value} onChange={(v) => setLayer(path, v)} />;
}

export function LVec3({ path, label, range }: { path: string; label: string; range?: number }) {
  const { layer, setLayer } = useStudio();
  const value = layer ? getIn(layer, path) : undefined;
  if (!Array.isArray(value) || value.length !== 3) return null;
  return <Vec3Input label={label} value={value as [number, number, number]} range={range} onChange={(v) => setLayer(path, v)} />;
}

export function GVec3({ path, label, range }: { path: string; label: string; range?: number }) {
  const { project, setGlobal } = useStudio();
  const value = getIn(project, path);
  if (!Array.isArray(value) || value.length !== 3) return null;
  return <Vec3Input label={label} value={value as [number, number, number]} range={range} onChange={(v) => setGlobal(path, v)} />;
}

export function normalizeOptions<T extends string>(options: readonly T[] | { value: T; label: string }[]): { value: T; label: string }[] {
  return (options as readonly (T | { value: T; label: string })[]).map((o) => (typeof o === "string" ? { value: o, label: titleCase(o) } : o));
}

export function titleCase(id: string): string {
  const spaced = id.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/[-_]/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const safe = /^#[0-9a-f]{6}$/i.test(value) ? value : "#ffffff";
  return (
    <label className="s3-text">
      <span>{label}</span>
      <input type="color" value={safe} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/** Palette of 2–8 colours, shown as a gradient bar. */
export function PaletteEditor({ palette, onChange }: { palette: string[]; onChange: (p: string[]) => void }) {
  const css = `linear-gradient(90deg, ${palette.map((c, i) => `${c} ${Math.round((i / Math.max(1, palette.length - 1)) * 100)}%`).join(", ")})`;
  const set = (i: number, c: string) => onChange(palette.map((x, k) => (k === i ? c : x)));
  return (
    <div className="ips-palette">
      <div className="s3-grad-bar" style={{ background: css }} />
      <div className="ips-swatches">
        {palette.map((c, i) => (
          <span key={i} className="ips-swatch">
            <input type="color" value={/^#[0-9a-f]{6}$/i.test(c) ? c : "#ffffff"} onChange={(e) => set(i, e.target.value)} aria-label={`Palette colour ${i + 1}`} />
            <button type="button" className="s3-x" disabled={palette.length <= 2} onClick={() => onChange(palette.filter((_, k) => k !== i))} aria-label={`Remove colour ${i + 1}`}>×</button>
          </span>
        ))}
        <button type="button" className="s3-btn" disabled={palette.length >= 8} onClick={() => onChange([...palette, palette[palette.length - 1] ?? "#ffffff"])}>+ Colour</button>
      </div>
    </div>
  );
}

export function Collapsible({ title, children, open = false, right }: { title: ReactNode; children: ReactNode; open?: boolean; right?: ReactNode }) {
  return (
    <details className="s3-item ips-item" open={open}>
      <summary><span>{title}</span>{right}</summary>
      <div className="ips-item-body">{children}</div>
    </details>
  );
}

/** Slider for a deformer parameter. */
export function DefSlider({ layerId, index, deformer, path, label }: { layerId: string; index: number; deformer: Deformer; path: string; label?: string }) {
  const { store } = useStudio();
  const def = deformerParam(path);
  const value = getIn(deformer, path);
  if (!def || typeof value !== "number") return null;
  return (
    <Range label={label ?? def.label} value={value} min={def.min} max={def.max} step={def.step} fmt={fmtOf(def)}
      onChange={(v) => store.updateLayer(layerId, (l) => setIn(l, `deformers.${index}.${path}`, v), { key: `d:${deformer.id}:${path}` })} />
  );
}

export function ForceSlider({ index, force, path, label }: { index: number; force: ForceField; path: string; label?: string }) {
  const { store } = useStudio();
  const def = forceParam(path);
  const value = getIn(force, path);
  if (!def || typeof value !== "number") return null;
  return <Range label={label ?? def.label} value={value} min={def.min} max={def.max} step={def.step} onChange={(v) => store.setValue(`forces.${index}.${path}`, v, `f:${force.id}:${path}`)} />;
}

/** Slider with an explicit range, for the few parameters that are not in the registry (not animatable). */
export function LN({ path, label, min, max, step = 0.01, hint }: { path: string; label: string; min: number; max: number; step?: number; hint?: string }) {
  const { layer, setLayer } = useStudio();
  const value = layer ? getIn(layer, path) : undefined;
  if (typeof value !== "number") return null;
  return <Range label={label} value={value} min={min} max={max} step={step} hint={hint} onChange={(v) => setLayer(path, v)} />;
}

export function GN({ path, label, min, max, step = 0.01, hint, fmt }: { path: string; label: string; min: number; max: number; step?: number; hint?: string; fmt?: (v: number) => string }) {
  const { project, setGlobal } = useStudio();
  const value = getIn(project, path);
  if (typeof value !== "number") return null;
  return <Range label={label} value={value} min={min} max={max} step={step} hint={hint} fmt={fmt} onChange={(v) => setGlobal(path, v)} />;
}

/** A button that opens the system file picker. */
export function FileButton({ label, accept = "image/*", multiple = false, onFiles, disabled, className = "s3-btn" }: { label: string; accept?: string; multiple?: boolean; onFiles: (files: File[]) => void; disabled?: boolean; className?: string }) {
  return (
    <label className={`${className} ips-file${disabled ? " disabled" : ""}`}>
      {label}
      <input
        type="file" accept={accept} multiple={multiple} disabled={disabled} hidden
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) onFiles(files); }}
      />
    </label>
  );
}
