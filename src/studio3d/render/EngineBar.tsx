import "./render.css";
import type { QualityMode, RenderEngine } from "./settings";

export interface EngineBarProps {
  engine: RenderEngine; requested: RenderEngine; webglSupported: boolean; mode: QualityMode; tierText: string;
  onEngine: (e: RenderEngine) => void; onMode: (m: QualityMode) => void;
}

/** Compact renderer + quality selector for the studio header. Switching engines never touches the project. */
export function EngineBar({ engine, requested, webglSupported, mode, tierText, onEngine, onMode }: EngineBarProps) {
  const fell = requested === "webgl" && engine === "canvas";
  return (
    <div className="s3-engine" role="group" aria-label="Rendering engine">
      <div className="s3-seg s3-engine-seg" role="radiogroup" aria-label="Renderer">
        <button type="button" role="radio" aria-checked={requested === "canvas"} className={requested === "canvas" ? "on" : ""} onClick={() => onEngine("canvas")} title="Lightweight Canvas 2D renderer: mathematical 3D projection, ideal for hero sections and small objects.">
          <span className="s3-long">2D Canvas</span><span className="s3-short">2D</span>
        </button>
        <button type="button" role="radio" aria-checked={requested === "webgl"} className={requested === "webgl" ? "on" : ""} onClick={() => onEngine("webgl")} title={webglSupported ? "GPU renderer: very large counts, the full Appearance engine and cinematic post-processing." : "WebGL2 is not available on this device; the 2D Canvas engine will be used."}>
          <span className="s3-long">WebGL</span><span className="s3-short">GL</span>
        </button>
      </div>
      <label className="s3-engine-q" title={tierText ? `Current quality: ${tierText}` : "Render quality"}>
        <span className="s3-sr">Render quality</span>
        <select value={mode} onChange={(e) => onMode(e.target.value as QualityMode)} aria-label="Render quality">
          <option value="auto">Auto</option>
          <option value="performance">Performance</option>
          <option value="quality">Quality</option>
        </select>
      </label>
      {fell && <span className="s3-engine-note" role="status">WebGL2 unavailable — drawing with 2D Canvas</span>}
    </div>
  );
}
