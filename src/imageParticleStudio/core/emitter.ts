/**
 * Pure helpers around the particle emitter (no GL, no DOM): timing, direction maths and the key that decides when the
 * launch-point pool has to be rebuilt. Shared by the runtime, the renderer's uniform packer, the UI and the tests.
 */
import { areaKey } from "./area";
import type { DispersionConfig, Emitter, ImageProject } from "./types";

/** Smallest pool the UI and the export scaler will produce. */
export const EMITTER_MIN_COUNT = 500;
/** Largest pool (GPU memory and vertex work grow linearly). */
export const EMITTER_MAX_COUNT = 400_000;

/** Per-particle life actually used for particle `r` in 0..1 (mirrors the vertex shader). */
export function particleLife(e: Pick<Emitter, "life" | "lifeVariation">, r: number): number {
  const v = Math.min(1, Math.max(0, e.lifeVariation));
  return Math.max(0.05, e.life * (1 - 0.6 * v + 1.2 * v * r));
}

/** Seconds from one birth of a particle to the next. A stream is continuous; the other styles wait for the next period. */
export function emissionCycle(e: Emitter, life: number): number {
  return e.style === "stream" ? life : Math.max(Math.max(0.05, e.period), life);
}

/**
 * The clock value at which the emission is fully established. Stills and thumbnails render at this time so a PNG shows the
 * stream (rather than the clean image the animation starts with). With `prewarm` the stream exists from the first frame.
 */
export function emitterSettleTime(e: Emitter): number {
  if (!e.enabled || e.prewarm) return 0;
  const longest = particleLife(e, 1);
  if (e.style === "stream") return e.delay + e.ramp + longest;
  return e.delay + e.ramp + emissionCycle(e, longest) + 0.5 * Math.min(e.life, Math.max(0.05, e.period));
}

/** Time at which every pool particle has been born at least once (the image has finished "filling" with dust). */
export function emitterFullTime(e: Emitter): number {
  return e.prewarm ? 0 : e.delay + e.ramp + emissionCycle(e, particleLife(e, 1));
}

/** Unit vector of the configured flight direction: angle in the image plane, optionally tilted towards the camera in 3D. */
export function emitterDirection(e: Pick<Emitter, "angle" | "elevation">, is3d: boolean): [number, number, number] {
  const el = is3d ? e.elevation : 0;
  const c = Math.cos(el);
  return [c * Math.cos(e.angle), c * Math.sin(e.angle), Math.sin(el)];
}

/** Angle (radians, 0 = right, counter-clockwise) for one of the eight compass directions used by the UI pad. */
export const COMPASS: Record<string, number> = {
  right: 0, upRight: Math.PI / 4, up: Math.PI / 2, upLeft: (3 * Math.PI) / 4, left: Math.PI, downLeft: (5 * Math.PI) / 4, down: (3 * Math.PI) / 2, downRight: (7 * Math.PI) / 4,
};

/** Normalises an angle to 0..2π. */
export function wrapAngle(a: number): number {
  const t = Math.PI * 2;
  return ((a % t) + t) % t;
}

/**
 * Everything that changes which image particles are launch points. When this key is stable the GPU pool is kept; changing
 * a pure look parameter (reach, size, wind, ...) never rebuilds it.
 */
export function emitterSourceKey(e: Emitter): string {
  const peel = e.style === "peel";
  const facing = e.direction === "angle" && (peel || e.facing > 0.001) ? `${(peel ? 1 : e.facing).toFixed(2)}@${wrapAngle(e.angle).toFixed(2)}@${peel ? "peel" : "face"}` : "-";
  return [e.count, e.source, facing, areaKey(e.area)].join("|");
}

/** Seconds until an animated dispersion has built up to its full strength (0 when it is still or off). */
export function dispersionSettleTime(d: DispersionConfig): number {
  return d.animate && d.amount > 0.001 ? d.delay + d.ramp + d.cycle : 0;
}

/** Latest settle time over the animated dispersion and every emitter (0 when nothing builds up): the clock for stills. */
export function projectSettleTime(project: ImageProject): number {
  let t = dispersionSettleTime(project.environment.dispersion);
  for (const l of project.layers) if (l.visible && l.emitter.enabled) t = Math.max(t, emitterSettleTime(l.emitter));
  return t;
}

/** True when at least one layer has an emitter switched on (cheap check used to skip pool work entirely). */
export function anyEmitter(project: ImageProject): boolean {
  return project.layers.some((l) => l.emitter.enabled);
}
