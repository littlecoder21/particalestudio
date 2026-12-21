import type { DeformerType } from "../core/types";

/**
 * Which parameters each deformer actually reads in the shader (rendering/shaderChunks.ts, GLSL_DEFORM). The panel only shows
 * these, so no slider is ever a dead control. "distortion" (domain warp) applies to every type.
 */
const WAVY = ["strength", "amplitude", "frequency", "speed", "phase"] as const;
const REGION = ["radius", "falloff"] as const;
export type DeformerControls = { keys: string[]; direction: boolean; centre: boolean };
const dc = (keys: readonly string[], opts: { direction?: boolean; centre?: boolean } = {}): DeformerControls => ({ keys: [...keys, "distortion"], direction: !!opts.direction, centre: !!opts.centre });
const WAVY_REGION = dc([...WAVY, ...REGION], { centre: true });
const ITERATED = dc([...WAVY, "iterations", ...REGION], { centre: true });
const PUSH = dc(["strength", ...REGION], { centre: true });
const SWIRL = dc(["strength", "speed", "phase", ...REGION], { centre: true });
const DEFORMER_CONTROLS: Record<DeformerType, DeformerControls> = {
  waveH: dc(WAVY), waveV: dc(WAVY),
  waveCircular: WAVY_REGION,
  radial: dc(["strength", "scale", ...REGION], { centre: true }),
  ripple: dc([...WAVY, "falloff"], { centre: true }),
  twist: dc(["strength", "frequency", "speed", "phase", ...REGION], { centre: true }),
  pinch: SWIRL, expand: PUSH, compress: PUSH,
  bend: dc(["strength", "amplitude", "scale", "speed", "phase"], { centre: true }),
  curve: dc(["strength", "amplitude", "scale"], { centre: true }),
  noise: WAVY_REGION, turbulence: ITERATED,
  directional: dc([...WAVY, ...REGION], { direction: true, centre: true }),
  local: PUSH, flow: ITERATED,
  xyz: dc(WAVY, { direction: true }),
  wave3d: WAVY_REGION,
  twist3d: dc(["strength", "frequency", "speed", "phase"], { direction: true, centre: true }),
  bend3d: dc(["strength", "amplitude", "scale", "speed", "phase"], { centre: true }),
  fold: dc([...WAVY, ...REGION], { direction: true, centre: true }),
  expand3d: PUSH, compress3d: PUSH,
  radial3d: WAVY_REGION,
  spherical: dc(["strength", "amplitude", "speed", "phase", ...REGION], { centre: true }),
  vortex: dc(["strength", "speed", "phase", ...REGION], { direction: true, centre: true }),
  noise3d: WAVY_REGION, volumetric: ITERATED,
  force3d: dc(["strength", "amplitude", "speed", "phase", ...REGION], { direction: true, centre: true }),
  multipoint: SWIRL,
};
export const deformerControls = (type: DeformerType): DeformerControls => DEFORMER_CONTROLS[type];
