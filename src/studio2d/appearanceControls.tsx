import type { ReactNode } from "react";

/* Small controls shared by the Appearance panel and the Structure sections. Styling lives in appearance.css. */

export function Slider({ label, value, min, max, step = 0.01, onChange, hint, suffix = "", digits = 2 }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void;
  hint?: string; suffix?: string; digits?: number;
}) {
  return (
    <label className="ap-row">
      <span className="ap-row-head">
        <span>{label}</span>
        <output>{value.toFixed(digits)}{suffix}</output>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Select<T extends string>({ label, value, options, onChange, hint }: {
  label: string; value: T; options: readonly T[]; onChange: (value: T) => void; hint?: string;
}) {
  return (
    <label className="ap-row">
      <span className="ap-row-head"><span>{label}</span></span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (value: boolean) => void; hint?: string }) {
  return (
    <label className="ap-row ap-toggle">
      <span className="ap-row-head">
        <span>{label}</span>
        <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      </span>
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

export function ColorField({ label, value, onChange, autoLabel }: {
  label: string; value: string; onChange: (value: string) => void; autoLabel?: string;
}) {
  return (
    <div className="ap-row">
      <span className="ap-row-head">
        <span>{label}</span>
        <span className="ap-color">
          <input type="color" value={value || "#ffffff"} onChange={(event) => onChange(event.target.value)} aria-label={label} />
          {autoLabel ? (
            <button type="button" className={`ap-mini ${value === "" ? "on" : ""}`} onClick={() => onChange("")}>{autoLabel}</button>
          ) : null}
        </span>
      </span>
    </div>
  );
}

export function Group({ title, note, open = false, children }: { title: string; note?: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="ap-group" open={open}>
      <summary>
        <span>{title}</span>
        {note ? <em>{note}</em> : null}
      </summary>
      <div className="ap-group-body">{children}</div>
    </details>
  );
}
