/**
 * Quality model shared by both engines.
 *
 * One ladder of tiers (0 = cheapest … 6 = full quality) describes what is cheap to give up first. Each renderer reads
 * the fields that apply to it, so "Auto / Performance / Quality" is one control, not two independent systems.
 *
 *   • particle COUNT is never a tier field: adaptation never removes particles or changes the composition;
 *   • explicit overrides in the project's renderer settings always win over the tier (and pin that parameter).
 */
import type { QualityProfile } from "../types";
import type { RenderEngine, RenderSettings } from "./settings";

export const MAX_TIER = 6;
/** The fixed tier used by "Performance" mode. */
export const PERFORMANCE_TIER = 2;

export interface RenderQuality {
  tier: number;
  /** Upper bound for devicePixelRatio. */
  dprCap: number;
  /** Multiplies the DPR: the backing store shrinks, the browser upscales it. */
  resolutionScale: number;
  /** WebGL bloom chain: 0 off, 1 three levels, 2 five levels. Canvas 2D: 0 off, ≥1 quarter-resolution glow. */
  bloomLevel: 0 | 1 | 2;
  /** Upper bound for simulation substeps. */
  simSubsteps: number;
  /** Multiplier for the neighbour-query stride (flocking behaviours): higher = cheaper. */
  neighborStride: number;
  /** Canvas 2D sprite detail: 0 plain, 1 default, 2 full (halo sprites, depth-sorted slices). */
  detail: 0 | 1 | 2;
  /** Which parameters an explicit override has pinned (the adaptive manager leaves them alone). */
  pinned: { resolution: boolean; bloom: boolean; simulation: boolean };
}

interface TierRow { scale: number; bloom: 0 | 1 | 2 | "base" | "cap1"; sub: number | "base" | "cap2"; stride: number; detail: 0 | 1 | 2; dprMul: number }
const LADDER: readonly TierRow[] = [
  /* 0 */ { scale: 0.5, bloom: 0, sub: 1, stride: 6, detail: 0, dprMul: 0.75 },
  /* 1 */ { scale: 0.6, bloom: 0, sub: 1, stride: 4, detail: 0, dprMul: 1 },
  /* 2 */ { scale: 0.7, bloom: "cap1", sub: 1, stride: 3, detail: 1, dprMul: 1 },
  /* 3 */ { scale: 0.8, bloom: "cap1", sub: "cap2", stride: 2, detail: 1, dprMul: 1 },
  /* 4 */ { scale: 0.9, bloom: "cap1", sub: "cap2", stride: 2, detail: 2, dprMul: 1 },
  /* 5 */ { scale: 1, bloom: "cap1", sub: "base", stride: 1.5, detail: 2, dprMul: 1 },
  /* 6 */ { scale: 1, bloom: "base", sub: "base", stride: 1, detail: 2, dprMul: 1 },
];
export const TIER_LABELS = ["Lowest", "Very low", "Low", "Medium", "Good", "High", "Maximum"] as const;
export const tierLabel = (tier: number) => TIER_LABELS[Math.max(0, Math.min(MAX_TIER, Math.round(tier)))];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** The tier a device starts at in Auto mode, before any measurement. Conservative on phones and weak CPUs. */
export function autoStartTier(env: { cores?: number; dpr?: number; coarsePointer?: boolean; particles?: number; engine: RenderEngine }): number {
  let tier = 5;
  const cores = env.cores ?? 8, dpr = env.dpr ?? 1;
  if (cores <= 4) tier -= 1;
  if (env.coarsePointer) tier -= 1;
  if (dpr > 2.5 && env.engine === "webgl") tier -= 1;
  if ((env.particles ?? 0) > (env.engine === "canvas" ? 12000 : 150000)) tier -= 1;
  return clamp(tier, 2, 5);
}

export interface ResolveInput { engine: RenderEngine; settings: RenderSettings; tier: number; base: QualityProfile }

/** Turns (mode, tier, project quality profile, overrides) into the concrete numbers a renderer applies. */
export function resolveQuality({ engine, settings, tier, base }: ResolveInput): RenderQuality {
  const eff = settings.mode === "quality" ? MAX_TIER : settings.mode === "performance" ? PERFORMANCE_TIER : clamp(Math.round(tier), 0, MAX_TIER);
  const row = LADDER[eff];
  const bloomBase = base.bloom as 0 | 1 | 2;
  let bloom: 0 | 1 | 2 = row.bloom === "base" ? bloomBase : row.bloom === "cap1" ? (Math.min(1, bloomBase) as 0 | 1) : row.bloom;
  let sub = row.sub === "base" ? base.maxSubsteps : row.sub === "cap2" ? Math.min(2, base.maxSubsteps) : Math.min(row.sub, base.maxSubsteps);
  let stride = base.neighborStride * row.stride;
  let scale = row.scale;
  let dprCap = (engine === "canvas" ? Math.min(2, base.dpr) : base.dpr) * row.dprMul;
  const pinned = { resolution: false, bloom: false, simulation: false };
  const o = engine === "webgl" ? settings.webgl : settings.canvas;
  if (o.dprCap > 0) { dprCap = o.dprCap; pinned.resolution = true; }
  if (engine === "webgl") {
    const g = settings.webgl;
    if (g.resolutionScale > 0) { scale = clamp(g.resolutionScale, 0.25, 1); pinned.resolution = true; }
    if (g.bloom !== "auto") { bloom = g.bloom === "off" ? 0 : g.bloom === "low" ? 1 : 2; pinned.bloom = true; }
    if (g.simulation === "fast") { sub = 1; stride = base.neighborStride * 3; pinned.simulation = true; }
    else if (g.simulation === "accurate") { sub = base.maxSubsteps; stride = base.neighborStride; pinned.simulation = true; }
  }
  // A mode that fixes the tier also pins everything the tier controls: nothing adapts behind the user's back.
  if (settings.mode !== "auto") { pinned.resolution = pinned.bloom = pinned.simulation = true; }
  return { tier: eff, dprCap: Math.max(0.5, dprCap), resolutionScale: scale, bloomLevel: bloom, simSubsteps: Math.max(1, Math.round(sub)), neighborStride: Math.max(1, stride), detail: row.detail, pinned };
}

/** The simulation profile a quality level implies (a copy: the project's QUALITY table is never mutated). */
export const simProfile = (q: RenderQuality, base: QualityProfile): QualityProfile => ({
  ...base, maxSubsteps: Math.max(1, Math.min(base.maxSubsteps, q.simSubsteps)), neighborStride: Math.max(1, Math.round(q.neighborStride)),
});

/** Effective backing-store DPR for a device: the smaller of the device ratio and the cap, times the resolution scale. */
export const effectiveDpr = (deviceDpr: number, q: Pick<RenderQuality, "dprCap" | "resolutionScale">) => Math.max(0.25, Math.min(deviceDpr || 1, q.dprCap) * q.resolutionScale);
