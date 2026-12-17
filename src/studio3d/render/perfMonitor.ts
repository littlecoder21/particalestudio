/**
 * Adaptive quality controller.
 *
 * Watches frame times and moves ONE tier at a time along the quality ladder (see quality.ts). It never touches the
 * particle count. To avoid visible fluctuation it uses:
 *   • a rolling window of the last ~2 s of frames (percentiles, not a single noisy frame);
 *   • separate thresholds for going down and for going up (hysteresis);
 *   • a hold time before every change and a cool-down after it;
 *   • a back-off: an upgrade that had to be reverted soon after is blocked for a growing period;
 *   • display awareness: frames that sit steadily at the display's refresh interval are "headroom", and a display
 *     locked to 30 Hz (low-power mode) is not mistaken for a slow GPU.
 * Pure TypeScript with injected time, so it is unit-tested with synthetic frame traces.
 */
export interface AdaptiveOptions {
  minTier: number; maxTier: number;
  /** p90 frame time above this (ms) is "too slow". */
  downMs: number;
  /** p90 must also be below this (ms) before an upgrade is considered. */
  upMs: number;
  /** How long "too slow" must persist before stepping down (ms). */
  downHold: number;
  /** How long there must be headroom before stepping up (ms). */
  upHold: number;
  cooldownDown: number; cooldownUp: number;
  window: number;
  /** Frames longer than this are tab switches / debugger stops and are ignored (ms). */
  ignoreAbove: number;
}
export const DEFAULT_ADAPTIVE: AdaptiveOptions = { minTier: 0, maxTier: 6, downMs: 20.5, upMs: 17.9, downHold: 1200, upHold: 7000, cooldownDown: 1500, cooldownUp: 6000, window: 120, ignoreAbove: 250 };

export interface PerfStats { avg: number; p50: number; p90: number; p10: number; fps: number; samples: number; cappedAt30: boolean }

export class AdaptiveQuality {
  tier: number;
  readonly opt: AdaptiveOptions;
  private ring: Float32Array; private n = 0; private head = 0; private scratch: Float32Array;
  private lastEval = -1e9; private lastChange = -1e9; private slowSince = -1; private fastSince = -1;
  private lastUpAt = -1e9; private blockUntil = new Map<number, number>(); private backoff = 15000;
  /** Number of tier changes made so far (for stats and tests). */
  changes = 0;

  constructor(startTier: number, opt: Partial<AdaptiveOptions> = {}) {
    this.opt = { ...DEFAULT_ADAPTIVE, ...opt };
    this.tier = Math.max(this.opt.minTier, Math.min(this.opt.maxTier, Math.round(startTier)));
    this.ring = new Float32Array(this.opt.window); this.scratch = new Float32Array(this.opt.window);
  }
  /** Forget everything measured so far (after a pause, a mode change or a settings change). */
  reset(tier?: number, now = 0) {
    if (tier !== undefined) this.tier = Math.max(this.opt.minTier, Math.min(this.opt.maxTier, Math.round(tier)));
    this.n = 0; this.head = 0; this.slowSince = this.fastSince = -1; this.lastChange = now; this.lastEval = now;
  }
  private clearWindow() { this.n = 0; this.head = 0; }

  stats(): PerfStats {
    const n = this.n; if (!n) return { avg: 0, p50: 0, p90: 0, p10: 0, fps: 0, samples: 0, cappedAt30: false };
    const s = this.scratch.subarray(0, n); s.set(this.ring.subarray(0, n)); s.sort();
    let sum = 0; for (let i = 0; i < n; i++) sum += s[i];
    const at = (q: number) => s[Math.min(n - 1, Math.floor(q * n))], p10 = at(0.1), p90 = at(0.9);
    return { avg: sum / n, p50: at(0.5), p90, p10, fps: 1000 / Math.max(0.001, sum / n), samples: n, cappedAt30: p10 > 29.5 && p10 < 36.5 && p90 < 40 };
  }

  /**
   * Feed one frame. `ms` is the wall-clock frame interval, `now` a monotonic clock (ms), `gpuMs` an optional GPU
   * time from a timer query (a GPU that needs longer than the frame interval is treated as the real cost).
   * Returns the new tier when it changed, otherwise null.
   */
  frame(ms: number, now: number, gpuMs = 0): number | null {
    if (!(ms > 0) || ms > this.opt.ignoreAbove) return null;
    this.ring[this.head] = Math.max(ms, gpuMs * 1.05); this.head = (this.head + 1) % this.ring.length; if (this.n < this.ring.length) this.n++;
    if (this.n < 36 || now - this.lastEval < 250) return null;
    this.lastEval = now;
    const st = this.stats(), o = this.opt;
    if (st.cappedAt30) { this.slowSince = this.fastSince = -1; return null; }
    const slow = st.p90 > o.downMs, headroom = st.p90 < o.upMs && st.p90 <= st.p10 * 1.3;
    if (slow) {
      this.fastSince = -1; if (this.slowSince < 0) this.slowSince = now;
      if (now - this.slowSince >= o.downHold && now - this.lastChange >= o.cooldownDown && this.tier > o.minTier) {
        if (now - this.lastUpAt < 12000) { this.blockUntil.set(this.tier, now + this.backoff); this.backoff = Math.min(240000, this.backoff * 2); }
        return this.move(this.tier - 1, now);
      }
    } else if (headroom) {
      this.slowSince = -1; if (this.fastSince < 0) this.fastSince = now;
      if (now - this.fastSince >= o.upHold && now - this.lastChange >= o.cooldownUp && this.tier < o.maxTier && (this.blockUntil.get(this.tier + 1) ?? 0) <= now) {
        this.lastUpAt = now; return this.move(this.tier + 1, now);
      }
    } else { this.slowSince = this.fastSince = -1; }
    return null;
  }
  private move(tier: number, now: number): number { this.tier = tier; this.lastChange = now; this.slowSince = this.fastSince = -1; this.clearWindow(); this.changes++; return tier; }
}
