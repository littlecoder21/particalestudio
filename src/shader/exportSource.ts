/**
 * What the Export menu can export. The flat shader and the 3D scene each provide one of these,
 * so both get the same tabs: Code (Custom / Website / Background), Image, Video and Project.
 */
import { buildShaderPackage, type PackageSettings, type ShaderPackage } from "./codePackage";
import { projectJson } from "./exporter";
import type { MaskPixels } from "./mask";
import type { ShaderRenderer } from "./renderer";
import type { ShaderProject } from "./types";

export interface ExportSource {
  kind: "shader" | "object";
  /** used for downloaded file names */
  name: string;
  /** shown under the dialog title */
  title: string;
  /** words the art draws itself (text mask or headline backdrop), so no heading is added */
  drawnText: string | null;
  build: (settings: PackageSettings) => ShaderPackage;
  /** the canvas a video is recorded from */
  canvas: () => HTMLCanvasElement | null;
  /** a picture at the given size; 0 × 0 = as shown */
  snapshot: (width: number, height: number, type: string) => Promise<Blob | null>;
  /** holds the render resolution while a video records */
  lock?: (recording: boolean) => void;
  projectJson: () => string;
  videoNote?: string;
}

export function shaderExportSource(
  project: ShaderProject,
  mask: MaskPixels | null,
  canvas: () => HTMLCanvasElement | null,
  renderer: () => ShaderRenderer | null,
): ExportSource {
  return {
    kind: "shader",
    name: project.name,
    title: project.name,
    drawnText: project.mask.enabled && project.mask.source.kind === "text" ? project.mask.source.text : null,
    build: (settings) => buildShaderPackage(project, mask, settings),
    canvas,
    snapshot: async (width, height, type) => {
      const r = renderer();
      return r ? r.snapshot(width || r.canvas.width, height || r.canvas.height, type) : null;
    },
    projectJson: () => projectJson(project),
  };
}
