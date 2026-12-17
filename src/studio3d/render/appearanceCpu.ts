/**
 * CPU evaluation of the part of the Appearance engine that Canvas 2D supports, read from the SAME packed `uAp`
 * block the WebGL shader reads (see appearance/uniforms.ts for the slot map), so both engines follow one source of
 * truth. Used by the studio's Canvas 2D renderer and by the lightweight website exporter.
 *
 * Supported: core size / size variation / brightness / opacity (+ their variation), particle classes (core, glow,
 * atmospheric, spark), halo sprites, depth cues, flicker, pulse and glints. Everything else (forms, structure,
 * colour response) is shader-only and is reported as such by capabilities.ts.
 */
export interface AppearanceArrays { size: Float32Array; alpha: Float32Array; halo: Uint8Array }
export const makeAppearanceArrays = (n = 0): AppearanceArrays => ({ size: new Float32Array(n), alpha: new Float32Array(n), halo: new Uint8Array(n) });
export const ensureAppearanceArrays = (a: AppearanceArrays, n: number): AppearanceArrays => (a.size.length >= n ? a : makeAppearanceArrays(Math.ceil(n * 1.25)));

const hash = (p: number) => { const s = Math.sin(p * 127.1) * 43758.5453; return s - Math.floor(s); };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** Fills per-particle size and alpha multipliers (brightness is folded into alpha) and halo flags. `ap` is the packed uAp block. */
export function computeAppearanceArrays(phase: ArrayLike<number>, n: number, ap: ArrayLike<number>, out: AppearanceArrays): void {
  const sd = ap[1], m1 = ap[13], m2 = ap[14], m3 = ap[15], coreMul = ap[4], bri = ap[6], opa = ap[7], bVar = ap[9], oVar = ap[10];
  const haloOn = ap[16] > 0.5, prob = ap[22], thr = ap[23];
  for (let i = 0; i < n; i++) {
    const ph = phase[i];
    const r1 = hash(ph * 53.3 + sd * 1.71 + 3), r2 = hash(ph * 29.3 + sd * 2.93 + 7), r3 = hash(ph * 17.9 + sd * 0.59 + 11), r4 = hash(ph * 41.1 + sd * 1.13 + 13), r9 = hash(ph * 11.3 + sd * 0.17 + 29);
    const cls = r1 < m1 ? 0 : r1 < m2 ? 1 : r1 < m3 ? 2 : 3;
    const clsSize = cls === 0 ? 1 : cls === 1 ? 1.45 : cls === 2 ? 2.6 + 1.6 * r9 : 0.85, clsAlpha = cls === 0 ? 1 : cls === 1 ? 0.9 : cls === 2 ? 0.16 : 1.35;
    const bMul = bri * (1 - bVar + (1 + bVar * 0.6 - (1 - bVar)) * r2), aMul = opa * (1 - oVar + oVar * r3);
    out.size[i] = coreMul * clsSize; out.alpha[i] = aMul * clsAlpha * bMul;
    out.halo[i] = haloOn && cls !== 2 && (cls === 1 || cls === 3 || (r4 < prob && Math.min(1, bMul * 0.6) >= thr)) ? 1 : 0;
  }
}

export interface AppearanceFrameParams {
  on: boolean; seed: number; micro: number; sizeVar: number; haloSize: number; haloAmount: number; profile: number;
  depthCue: { amount: number; size: number; opacity: number; brightness: number } | null; glint: number; flicker: number; pulse: number;
}
/** The scalar (per-frame, not per-particle) Appearance parameters Canvas 2D uses. */
export function appearanceFrameParams(ap: ArrayLike<number>): AppearanceFrameParams {
  const on = ap[0] > 0.5, cap = Math.max(1, ap[2]);
  return {
    on, seed: ap[1], micro: ap[11] || 1, sizeVar: ap[5], profile: ap[12],
    haloSize: clamp(ap[18], 1, cap) * 0.9 + 0.6, haloAmount: clamp(ap[17] * 0.45, 0, 0.6),
    depthCue: ap[30] > 0 ? { amount: ap[30], size: ap[32], opacity: ap[33], brightness: ap[34] } : null,
    glint: ap[36], flicker: ap[37], pulse: ap[38],
  };
}
/** Sprite name for an Appearance core profile (1 hard point, 2 soft point, 3 tiny disc, 4 light point, 5 micro dot). */
export const profileSprite = (profile: number): "hard" | "soft" | null => (profile <= 0 ? null : profile === 1 || profile === 3 || profile === 5 ? "hard" : "soft");
