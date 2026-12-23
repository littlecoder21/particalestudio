import { createContext, useContext } from "react";
import type { StudioRuntime } from "../runtime/StudioRuntime";
import type { ImageAsset, ImageProject, Layer } from "../core/types";
import type { ProjectStore } from "../state/ProjectStore";
import type { StudioPrefs } from "../state/persistence";

export type ToastKind = "info" | "ok" | "error";

/** Which effect's area is being edited on the picture. */
export type AreaTarget = "emitter" | "dispersion";

export interface StudioApi {
  store: ProjectStore;
  project: ImageProject;
  /** The layer selected in the layers panel (undefined while the project is empty). */
  layer: Layer | undefined;
  runtime: () => StudioRuntime | null;
  prefs: StudioPrefs;
  setPrefs: (patch: Partial<StudioPrefs>) => void;
  /** Sets a layer value by path relative to the layer ("appearance.size"). Drags coalesce into one undo step. */
  setLayer: (rel: string, value: unknown) => void;
  /** Sets a value anywhere in the project ("camera.fov"). */
  setGlobal: (path: string, value: unknown) => void;
  notify: (text: string, kind?: ToastKind) => void;
  /** Adds an asset: as a new layer, to the active layer's morph chain, or replacing chain entry `index`. */
  addAsset: (asset: ImageAsset, target: "layer" | "chain" | "replace", index?: number) => void;
  importFiles: (files: File[], target: "layer" | "chain" | "replace", index?: number) => Promise<void>;
  layerStates: ReadonlyMap<string, { state: string; message?: string }>;
  busy: string;
  areaEdit: AreaTarget | null;
  setAreaEdit: (target: AreaTarget | null) => void;
}

export const StudioContext = createContext<StudioApi | null>(null);

export function useStudio(): StudioApi {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used inside <ImageParticleStudio>");
  return ctx;
}
