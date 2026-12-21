/**
 * Quality presets and the adaptive level-of-detail controller.
 *
 * Level of detail works because every particle prefix is a thinner but evenly spread version of the image (see
 * ParticleBuffer): drawing and simulating only the first `fraction * count` particles keeps the picture intact while
 * the cost falls linearly. Particle size is derived from the active count, so thinning never leaves holes.
 */
import type { QualityPreset, RenderConfig } from "../core/types";

export type FixedQuality = Exclude<QualityPreset, "custom">;

export const QUALITY_PRESETS: Record<FixedQuality, Omit<RenderConfig, "quality">> = {
  low: { particleCap: 60_000, renderScale: 0.75, adaptive: true, targetFps: 30, postFx: false },
  medium: { particleCap: 160_000, renderScale: 0.9, adaptive: true, targetFps: 45, postFx: true },
  high: { particleCap: 400_000, renderScale: 1, adaptive: true, targetFps: 50, postFx: true },
  ultra: { particleCap: 1_000_000, renderScale: 1.25, adaptive: true, targetFps: 55, postFx: true },
};

export function applyQuality(render: RenderConfig, preset: QualityPreset): RenderConfig {
  if (preset === "custom") return { ...render, quality: "custom" };
  return { ...QUALITY_PRESETS[preset], quality: preset };
}

/** Fraction of all particles allowed by the hard cap. */
export function capFraction(total: number, cap: number): number {
  return total <= 0 ? 1 : Math.min(1, Math.max(0.02, cap / total));
}

export const MIN_FRACTION = 0.15;

/** Watches frame time and moves the level of detail up or down with hysteresis so it never flickers. */
export class AdaptiveQuality {
  fraction = 1;
  private ema = 16;
  private frames = 0;
  private cooldown = 0;

  reset(): void { this.fraction = 1; this.ema = 16; this.frames = 0; this.cooldown = 30; }

  /** Feed the wall-clock frame time in milliseconds; returns the fraction to use for the next frame. */
  update(frameMs: number, targetFps: number, enabled: boolean): number {
    if (!enabled) { this.fraction = 1; return 1; }
    this.ema += (Math.min(frameMs, 200) - this.ema) * 0.08;
    this.frames++;
    if (this.cooldown > 0) { this.cooldown--; return this.fraction; }
    const budget = 1000 / Math.max(10, targetFps);
    if (this.ema > budget * 1.18 && this.fraction > MIN_FRACTION) {
      this.fraction = Math.max(MIN_FRACTION, this.fraction * 0.88);
      this.cooldown = 24;
    } else if (this.ema < budget * 0.72 && this.fraction < 1) {
      this.fraction = Math.min(1, this.fraction * 1.06 + 0.005);
      this.cooldown = 40;
    }
    return this.fraction;
  }

  get smoothedMs(): number { return this.ema; }
}

/** Active particle count for a layer of `n` particles. Rounded so tiny fraction changes do not trigger re-initialisation. */
export function activeCount(n: number, fraction: number): number {
  const q = Math.round(fraction * 64) / 64;
  return Math.max(1, Math.min(n, Math.ceil(n * Math.max(MIN_FRACTION, q))));
}
