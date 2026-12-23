import type {
  Appearance, BackgroundConfig, CameraConfig, DepthConfig, Deformer, Emitter, EnvironmentConfig, ForceField, Formation, InteractionConfig, LightConfig,
  MicroMotion, MorphConfig, PhysicsConfig, RenderConfig, SamplingConfig, StudioMode,
} from "../core/types";
import type { EasingName } from "../animation/easing";

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends (infer U)[] ? U[] : T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type PresetCategory = "Emission" | "Dispersion" | "Image Reconstruction" | "Atmospheric" | "Formation" | "Disintegration" | "Deformation" | "3D" | "Interaction" | "Morph" | "Custom";

/** One keyframe of a preset animation: [time seconds, value, easing]. */
export type PresetKey = [number, number, EasingName?];

export interface PresetTrack {
  /**
   * What the track drives. Layer parameters are written relative to the layer ("formation.progress"), global ones carry an
   * "@" ("@camera.yaw"), and forces / deformers are addressed by position ("force[0].strength", "deformer[1].amplitude").
   */
  target: string;
  keys: PresetKey[];
}

export interface PresetTimeline {
  duration?: number;
  loop?: "none" | "loop" | "pingpong";
  autoplay?: boolean;
  tracks: PresetTrack[];
}

export interface PresetPatch {
  mode?: StudioMode;
  sampling?: DeepPartial<SamplingConfig>;
  depth?: Partial<DepthConfig>;
  appearance?: Partial<Appearance>;
  motion?: Partial<MicroMotion>;
  formation?: Partial<Formation>;
  morph?: Partial<MorphConfig>;
  /** The particle emitter; absent means "no emitter" (applying the preset switches the layer's emitter off). */
  emitter?: Partial<Emitter>;
  deformers?: (Partial<Deformer> & Pick<Deformer, "type">)[];
  forces?: (Partial<ForceField> & Pick<ForceField, "type">)[];
  environment?: DeepPartial<EnvironmentConfig>;
  physics?: Partial<PhysicsConfig>;
  interaction?: Partial<InteractionConfig>;
  light?: Partial<LightConfig>;
  camera?: Partial<CameraConfig>;
  background?: Partial<BackgroundConfig>;
  render?: Partial<RenderConfig>;
  timeline?: PresetTimeline;
}

export interface Preset {
  id: string;
  name: string;
  category: PresetCategory;
  description: string;
  /** Two colours for the preset card. */
  swatch: [string, string];
  patch: PresetPatch;
  custom?: boolean;
}
