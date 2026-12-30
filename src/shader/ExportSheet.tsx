import { useEffect, useRef, useState, type ComponentType } from "react";
import CodeExportPanel from "./CodeExportPanel";
import { DEFAULT_PACKAGE_SETTINGS } from "./codePackage";
import { ChoiceGroup } from "./controls";
import { slugify } from "./exporter";
import type { ExportSource } from "./exportSource";
import { IconClose, IconCode, IconDownload, IconFile, IconImage, IconVideo } from "./icons";

/* ───────────────────────── helpers ───────────────────────── */

const IMAGE_SIZES = [
  { id: "preview", label: "Preview size", w: 0, h: 0 },
  { id: "720", label: "1280 × 720", w: 1280, h: 720 },
  { id: "1080", label: "1920 × 1080", w: 1920, h: 1080 },
  { id: "1440", label: "2560 × 1440", w: 2560, h: 1440 },
  { id: "4k", label: "3840 × 2160", w: 3840, h: 2160 },
] as const;
type ImageSizeId = (typeof IMAGE_SIZES)[number]["id"];

const IMAGE_FORMATS = ["PNG", "JPG"] as const;
type ImageFormat = (typeof IMAGE_FORMATS)[number];

type SheetTab = "code" | "image" | "video" | "project";

const TABS: Array<{ id: SheetTab; label: string; icon: ComponentType<{ size?: number }> }> = [
  { id: "code", label: "Code", icon: IconCode },
  { id: "image", label: "Image", icon: IconImage },
  { id: "video", label: "Video", icon: IconVideo },
  { id: "project", label: "Project", icon: IconFile },
];

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const downloadText = (text: string, filename: string, mime: string): void =>
  downloadBlob(new Blob([text], { type: mime }), filename);

/* ───────────────────────── sheet ───────────────────────── */

interface ExportSheetProps {
  open: boolean;
  /** what is on screen: the flat shader or the 3D scene */
  source: ExportSource;
  onClose: () => void;
  /** opens a saved shader or 3D scene and returns its name; throws for any other file */
  onLoadFile: (text: string) => string;
  onRecordingChange: (recording: boolean) => void;
  showToast: (message: string) => void;
}

/**
 * One export menu for everything — shaders and 3D shapes: code, PNG / JPG images, video and project files.
 * It is a bottom sheet on phones and a centred dialog on larger screens.
 */
export default function ExportSheet({
  open,
  source,
  onClose,
  onLoadFile,
  onRecordingChange,
  showToast,
}: ExportSheetProps) {
  const [tab, setTab] = useState<SheetTab>("code");
  /* each kind keeps its own names and options; a 3D scene starts without placeholder text */
  const [codeSettings, setCodeSettings] = useState({
    shader: DEFAULT_PACKAGE_SETTINGS,
    object: { ...DEFAULT_PACKAGE_SETTINGS, content: false },
  });
  const [imageSize, setImageSize] = useState<ImageSizeId>("1080");
  const [imageFormat, setImageFormat] = useState<ImageFormat>("PNG");
  const [videoSeconds, setVideoSeconds] = useState(6);
  const [videoFps, setVideoFps] = useState(60);
  const [recording, setRecording] = useState(false);
  const [progress, setProgress] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /* Esc closes the sheet */
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  /* never leave a recorder running if the studio goes away */
  useEffect(
    () => () => {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    },
    [],
  );

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const name = onLoadFile(await file.text());
      showToast(`Loaded ${name}`);
      onClose();
    } catch {
      showToast("That file isn't a Particle Studio project");
    }
  };

  const exportImage = async () => {
    const canvas = source.canvas();
    if (!canvas) return;
    const size = IMAGE_SIZES.find((s) => s.id === imageSize) ?? IMAGE_SIZES[0];
    const w = size.w || canvas.width;
    const h = size.h || canvas.height;
    const jpg = imageFormat === "JPG";
    const blob = await source.snapshot(w, h, jpg ? "image/jpeg" : "image/png");
    if (!blob) {
      showToast("Couldn't render the image");
      return;
    }
    downloadBlob(blob, `${slugify(source.name)}-${w}x${h}.${jpg ? "jpg" : "png"}`);
    showToast(`${imageFormat} saved · ${w} × ${h}`);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  };

  const startRecording = () => {
    const canvas = source.canvas();
    if (!canvas || typeof MediaRecorder === "undefined" || typeof canvas.captureStream !== "function") {
      showToast("Video recording isn't supported in this browser");
      return;
    }
    const stream = canvas.captureStream(videoFps);
    const mimeType = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 12_000_000 } : undefined);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      showToast("Couldn't start the video recorder");
      return;
    }
    const isMp4 = (recorder.mimeType || mimeType || "").includes("mp4");
    const fileName = `${slugify(source.name)}.${isMp4 ? "mp4" : "webm"}`;
    const lock = source.lock;
    lock?.(true);
    const chunks: Blob[] = [];
    const started = performance.now();
    const timer = window.setInterval(() => {
      const ratio = (performance.now() - started) / (videoSeconds * 1000);
      setProgress(Math.min(1, ratio));
      if (ratio >= 1 && recorder.state !== "inactive") recorder.stop();
    }, 100);
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = () => {
      window.clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      lock?.(false);
      setRecording(false);
      onRecordingChange(false);
      setProgress(0);
      if (chunks.length > 0) {
        downloadBlob(new Blob(chunks, { type: isMp4 ? "video/mp4" : "video/webm" }), fileName);
        showToast(isMp4 ? "MP4 video saved" : "WebM video saved");
      }
    };
    recorder.start(250);
    recorderRef.current = recorder;
    setRecording(true);
    onRecordingChange(true);
  };

  /* ───────── panes ───────── */

  const renderPane = () => {
    switch (tab) {
      case "code":
        /* generating the packages is only worth doing while the sheet is open */
        return open ? (
          <CodeExportPanel
            key={source.kind}
            source={source}
            settings={codeSettings[source.kind]}
            onChange={(next) => setCodeSettings((all) => ({ ...all, [source.kind]: next }))}
            onDownload={downloadBlob}
            showToast={showToast}
          />
        ) : null;

      case "image":
        return (
          <div className="export-pane">
            <p className="field-help">Renders the current frame at full resolution, independent of your screen.</p>
            <label className="svg-select-control">
              Size
              <select value={imageSize} onChange={(event) => setImageSize(event.target.value as ImageSizeId)}>
                {IMAGE_SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <ChoiceGroup label="Format" value={imageFormat} options={IMAGE_FORMATS} onChange={setImageFormat} />
            <button type="button" className="svg-upload-button" onClick={() => void exportImage()}>
              <IconDownload size={15} /> Download {imageFormat}
            </button>
          </div>
        );

      case "video":
        return (
          <div className="export-pane">
            <p className="field-help">Records the live canvas to a video file. Leave the preview running while it records.</p>
            {source.videoNote && <p className="field-help">{source.videoNote}</p>}
            <div className="video-options">
              <label className="svg-select-control">
                Length
                <select value={videoSeconds} onChange={(event) => setVideoSeconds(Number(event.target.value))} disabled={recording}>
                  {[3, 6, 10, 15].map((s) => (
                    <option key={s} value={s}>
                      {s} seconds
                    </option>
                  ))}
                </select>
              </label>
              <label className="svg-select-control">
                Frame rate
                <select value={videoFps} onChange={(event) => setVideoFps(Number(event.target.value))} disabled={recording}>
                  <option value={30}>30 fps</option>
                  <option value={60}>60 fps</option>
                </select>
              </label>
            </div>
            {recording && (
              <div className="record-progress">
                <i style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
            )}
            <button
              type="button"
              className={`svg-upload-button ${recording ? "recording-button" : ""}`}
              onClick={recording ? stopRecording : startRecording}
            >
              {recording ? "■ Stop & save" : "● Record video"}
            </button>
          </div>
        );

      case "project":
        return (
          <div className="export-pane">
            <p className="field-help">
              {source.kind === "shader"
                ? "Save the full project (layers, colours, mask, touch rules) as JSON and load it back any time."
                : "Save the 3D scene (objects, materials, layout and the shaders they wear) as JSON. Loading it also brings back the current shader if an object wears it."}
            </p>
            <div className="export-actions">
              <button
                type="button"
                className="svg-upload-button"
                onClick={() => {
                  downloadText(source.projectJson(), `${slugify(source.name)}.json`, "application/json");
                  showToast("Project JSON downloaded");
                }}
              >
                <IconDownload size={15} /> Save JSON
              </button>
              <button type="button" className="svg-upload-button" onClick={() => fileInputRef.current?.click()}>
                Load JSON
              </button>
            </div>
            <input
              ref={fileInputRef}
              className="visually-hidden"
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                void loadFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        );
    }
  };

  return (
    <div className={`export-layer ${open ? "open" : ""}`} aria-hidden={!open}>
      <button type="button" className="export-backdrop" aria-label="Close export" tabIndex={open ? 0 : -1} onClick={onClose} />
      <section className="export-sheet" role="dialog" aria-modal="true" aria-label="Export">
        <header className="export-sheet-head">
          <div className="export-sheet-title">
            <b>Export</b>
            <small>{source.title}</small>
          </div>
          <button type="button" className="bar-icon" aria-label="Close export" tabIndex={open ? 0 : -1} onClick={onClose}>
            <IconClose size={16} />
          </button>
        </header>
        <div className="export-tabs" role="tablist" aria-label="Export type">
          {TABS.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                tabIndex={open ? 0 : -1}
                className={tab === t.id ? "active" : ""}
                onClick={() => setTab(t.id)}
              >
                <Icon size={14} />
                {t.label}
              </button>
            );
          })}
        </div>
        <div className="export-sheet-body">{renderPane()}</div>
      </section>
    </div>
  );
}
