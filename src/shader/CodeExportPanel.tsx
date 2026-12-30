import { useMemo, useState } from "react";
import { ChoiceGroup, RangeControl, ToggleRow } from "./controls";
import {
  BLOCK_HEIGHTS,
  DEFAULT_FILE_NAMES,
  PACKAGE_MODES,
  QUALITY_LEVELS,
  ROOT_TAGS,
  packageZip,
  type BlockHeightId,
  type FileNames,
  type PackageFile,
  type PackageSettings,
  type Quality,
  type RootTag,
} from "./codePackage";
import type { ExportSource } from "./exportSource";
import { IconCopy, IconDownload } from "./icons";

const QUALITIES = Object.keys(QUALITY_LEVELS) as Quality[];
/** the only wording that differs between the two kinds */
const WORDS = {
  shader: {
    pointer: "The shader reacts to the pointer",
    drawn: "Your text mask draws the words, so no placeholder text is added.",
    content: "Placeholder content on top of the shader",
    description: "Shader description",
  },
  object: {
    pointer: "Drag to throw, tap to spin",
    drawn: "The headline backdrop draws the words, so no placeholder text is added.",
    content: "Placeholder content on top of the 3D scene",
    description: "Scene description",
    custom: "A complete page, plus React and the scene file.",
  },
} as const;
const FILE_FIELDS: Array<{ key: keyof FileNames; label: string }> = [
  { key: "html", label: "HTML file" },
  { key: "css", label: "CSS file" },
  { key: "js", label: "JavaScript file" },
];

interface TextFieldProps {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  note?: string;
  warn?: boolean;
}

function TextField({ label, value, placeholder, onChange, note, warn }: TextFieldProps) {
  return (
    <label className="code-field">
      {label}
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        maxLength={200}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
      />
      {note && <small className={warn ? "warn" : undefined}>{note}</small>}
    </label>
  );
}

interface CodeExportPanelProps {
  source: ExportSource;
  settings: PackageSettings;
  onChange: (settings: PackageSettings) => void;
  onDownload: (blob: Blob, filename: string) => void;
  showToast: (message: string) => void;
}

export default function CodeExportPanel({ source, settings, onChange, onDownload, showToast }: CodeExportPanelProps) {
  const [fileIndex, setFileIndex] = useState(0);
  const pkg = useMemo(() => source.build(settings), [source, settings]);
  const words = WORDS[source.kind];

  const mode = settings.mode;
  const file: PackageFile = pkg.files[fileIndex] ?? (pkg.files[0] as PackageFile);
  /* a transparent 3D export has no headline backdrop, so it can take a heading again */
  const clear = source.kind === "object" && settings.transparent && mode !== "custom";

  const set = <K extends keyof PackageSettings>(key: K, value: PackageSettings[K]) => onChange({ ...settings, [key]: value });

  /* the embedded mask is a long base64 string — keep it out of the preview box, not out of the download */
  const preview = useMemo(() => {
    if (!pkg.maskUrl || !file.content.includes(pkg.maskUrl)) return file.content;
    const kb = Math.max(1, Math.round(pkg.maskUrl.length / 1024));
    return file.content.split(pkg.maskUrl).join(`data:image/png;base64,…(${kb} KB mask texture — included when you copy or download)`);
  }, [pkg, file]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file.content);
      showToast(`${file.name} copied`);
    } catch {
      showToast("Copy failed — download the file instead");
    }
  };

  const download = () => {
    const name = file.name.split("/").pop() ?? file.name;
    onDownload(new Blob([file.content], { type: file.mime }), name);
    showToast(`${name} downloaded`);
  };

  const contentFields = () => {
    if (source.drawnText !== null && !clear) return <p className="field-help">{words.drawn}</p>;
    return (
      <>
        <ToggleRow
          title="Heading and text"
          description={words.content}
          enabled={settings.content}
          onChange={(value) => set("content", value)}
        />
        {settings.content && (
          <div className="code-pair">
            <TextField label="Heading" value={settings.heading} placeholder={source.name} onChange={(v) => set("heading", v)} />
            <TextField
              label="Text"
              value={settings.tagline}
              placeholder={mode === "custom" ? words.description : "Your own content"}
              onChange={(v) => set("tagline", v)}
            />
          </div>
        )}
      </>
    );
  };

  return (
    <div className="export-pane">
      <div className="export-modes" role="group" aria-label="Code export type">
        {PACKAGE_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={m.id === mode ? "selected" : ""}
            aria-pressed={m.id === mode}
            onClick={() => {
              setFileIndex(0);
              set("mode", m.id);
            }}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p className="field-help">{mode === "custom" && source.kind === "object" ? WORDS.object.custom : PACKAGE_MODES.find((m) => m.id === mode)?.hint}</p>

      {mode === "custom" && contentFields()}

      {source.kind === "object" && mode !== "custom" && (
        <ToggleRow
          title="Transparent backdrop"
          description="Only the objects: your page shows through between them"
          enabled={settings.transparent}
          onChange={(value) => set("transparent", value)}
        />
      )}

      {mode === "website" && (
        <>
          <div className="code-pair">
            <label className="svg-select-control">
              Element
              <select value={settings.tag} onChange={(event) => set("tag", event.target.value as RootTag)}>
                {ROOT_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    {`<${tag}>`}
                  </option>
                ))}
              </select>
            </label>
            <label className="svg-select-control">
              Height
              <select value={settings.height} onChange={(event) => set("height", event.target.value as BlockHeightId)}>
                {BLOCK_HEIGHTS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {contentFields()}
        </>
      )}

      {mode === "background" && (
        <>
          <TextField
            label="Section selector (optional)"
            value={settings.hostSelector}
            placeholder=".hero or #pricing"
            onChange={(v) => set("hostSelector", v)}
            warn={pkg.selectorRejected}
            note={
              pkg.selectorRejected
                ? "That selector can't be written into CSS, so it was left out."
                : "Leave empty: the section holding the layer is found automatically."
            }
          />
          <RangeControl label="Opacity" value={settings.opacity} min={20} max={100} step={1} reset={100} display={`${settings.opacity}%`} onChange={(v) => set("opacity", v)} />
          <RangeControl label="Darken for readability" value={settings.dim} min={0} max={70} step={1} reset={0} display={settings.dim ? `${settings.dim}%` : "Off"} onChange={(v) => set("dim", v)} />
        </>
      )}

      <details className="code-more">
        <summary>More options</summary>
        <div>
          <ToggleRow
            title="Cursor and touch"
            description={words.pointer}
            enabled={settings.pointer}
            onChange={(value) => set("pointer", value)}
          />
          <ChoiceGroup label="Render quality" value={settings.quality} options={QUALITIES} onChange={(v) => set("quality", v)} />
          {mode !== "custom" && (
            <>
              <TextField
                label="Class name"
                value={mode === "website" ? settings.websiteClass : settings.backgroundClass}
                placeholder={pkg.className}
                onChange={(v) => set(mode === "website" ? "websiteClass" : "backgroundClass", v)}
                note={`Used as .${pkg.className}`}
              />
              {FILE_FIELDS.map(({ key, label }) => (
                <TextField
                  key={key}
                  label={label}
                  value={settings.files[mode][key]}
                  placeholder={DEFAULT_FILE_NAMES[mode][key]}
                  onChange={(v) => set("files", { ...settings.files, [mode]: { ...settings.files[mode], [key]: v } })}
                  note={settings.files[mode][key] === pkg.fileNames[key] ? undefined : `Saved as ${pkg.fileNames[key]}`}
                />
              ))}
            </>
          )}
        </div>
      </details>

      <div className="code-files" role="group" aria-label="File to show">
        {pkg.files.map((f, index) => (
          <button
            key={index}
            type="button"
            className={`choice-button ${f === file ? "selected" : ""}`}
            aria-pressed={f === file}
            onClick={() => setFileIndex(index)}
          >
            {f.name.split("/").pop()}
          </button>
        ))}
      </div>
      <textarea className="code-preview" readOnly spellCheck={false} value={preview} aria-label={`Contents of ${file.name}`} />
      <div className="export-actions">
        <button type="button" className="svg-upload-button" onClick={() => void copy()}>
          <IconCopy size={15} /> Copy
        </button>
        <button type="button" className="svg-upload-button" onClick={download}>
          <IconDownload size={15} /> Download
        </button>
      </div>
      <button
        type="button"
        className="svg-upload-button"
        onClick={() => {
          onDownload(packageZip(pkg), pkg.zipName);
          showToast("ZIP downloaded");
        }}
      >
        <IconDownload size={15} /> Download all as ZIP
      </button>

      {mode !== "custom" && (
        <ol className="code-steps">
          <li>
            Link <code>{pkg.fileNames.css}</code> in your page's head.
          </li>
          <li>
            {mode === "website" ? (
              <>
                Paste the block from <code>{pkg.fileNames.html}</code> where you want it.
              </>
            ) : (
              <>
                Paste the <code>.{pkg.className}</code> line as the first child of your section.
              </>
            )}
          </li>
          <li>
            Add <code>{pkg.fileNames.js}</code> once, before <code>&lt;/body&gt;</code>.
          </li>
        </ol>
      )}
    </div>
  );
}
