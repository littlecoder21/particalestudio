import { useEffect, useMemo, useState } from "react";
import { buildZip } from "../exporter";
import type { ShaderProject } from "../types";
import { buildExport, type ExportFile } from "./exportScene";
import type { ObjectScene } from "./scene";

interface ObjectExportSheetProps {
  open: boolean;
  scene: ObjectScene;
  resolve: (skin: string) => ShaderProject | null;
  snapshot: () => Promise<Blob | null>;
  onClose: () => void;
  showToast: (message: string) => void;
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const size = (text: string): string => `${(new Blob([text]).size / 1024).toFixed(1)} KB`;

export default function ObjectExportSheet({ open, scene, resolve, snapshot, onClose, showToast }: ObjectExportSheetProps) {
  const [name, setName] = useState("script.js");
  const files = useMemo<ExportFile[]>(() => (open ? buildExport(scene, resolve) : []), [open, scene, resolve]);
  const file = files.find((f) => f.name === name) ?? files[0];

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const copy = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      showToast(`Copied ${file.name}`);
    } catch {
      showToast("Couldn't copy — select the code and copy it by hand");
    }
  };

  return (
    <div className={`export-layer ${open ? "open" : ""}`}>
      <button type="button" className="export-backdrop" aria-label="Close export" tabIndex={open ? 0 : -1} onClick={onClose} />
      <section className="export-sheet" role="dialog" aria-modal="true" aria-label="Export 3D scene">
        <header className="export-sheet-head">
          <div className="export-sheet-title">
            <b>Export 3D scene</b>
            <small>
              {scene.objects.length} object{scene.objects.length === 1 ? "" : "s"} · no libraries
            </small>
          </div>
          <button type="button" className="bar-icon" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <div className="export-sheet-body">
          <div className="export-pane">
            <button type="button" className="svg-upload-button" onClick={() => download(buildZip(files), "3d-scene.zip")}>
              Download ZIP — index.html, style.css, script.js
            </button>
            <div className="code-files">
              {files.map((f) => (
                <button key={f.name} type="button" className={`choice-button ${f.name === file?.name ? "selected" : ""}`} onClick={() => setName(f.name)}>
                  {f.name} · {size(f.content)}
                </button>
              ))}
            </div>
            <textarea className="code-preview" readOnly value={file?.content ?? ""} aria-label={file?.name ?? "Code"} spellCheck={false} />
            <div className="export-actions">
              <button type="button" className="svg-upload-button secondary" onClick={copy}>
                Copy {file?.name}
              </button>
              <button
                type="button"
                className="svg-upload-button secondary"
                onClick={async () => {
                  const image = await snapshot();
                  if (image) download(image, "3d-scene.png");
                  else showToast("Couldn't capture the picture");
                }}
              >
                Save PNG
              </button>
            </div>
            <p className="field-help">Keep the three files in one folder and open index.html. To add it to your own page, use the canvas and the script tag.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
