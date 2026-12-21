/**
 * Easing curves shared by the timeline (CPU) and the formation shader (GPU).
 * The order of EASING_NAMES is the integer id the shader switches on, so the GLSL
 * copy in rendering/shaderChunks.ts must keep the same order.
 */
export const EASING_NAMES = [
  "linear",
  "inQuad", "outQuad", "inOutQuad",
  "inCubic", "outCubic", "inOutCubic",
  "inSine", "outSine", "inOutSine",
  "outExpo", "inOutExpo",
  "outBack", "inOutBack",
  "outElastic", "outBounce",
] as const;

export type EasingName = (typeof EASING_NAMES)[number];

const C1 = 1.70158;
const C2 = C1 * 1.525;
const C3 = C1 + 1;
const C4 = (2 * Math.PI) / 3;

function outBounce(t: number): number {
  const n1 = 7.5625, d1 = 2.75;
  if (t < 1 / d1) return n1 * t * t;
  if (t < 2 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
  if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
  t -= 2.625 / d1;
  return n1 * t * t + 0.984375;
}

export const EASINGS: Record<EasingName, (t: number) => number> = {
  linear: (t) => t,
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOutQuad: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
  inCubic: (t) => t * t * t,
  outCubic: (t) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inSine: (t) => 1 - Math.cos((t * Math.PI) / 2),
  outSine: (t) => Math.sin((t * Math.PI) / 2),
  inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  inOutExpo: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? Math.pow(2, 20 * t - 10) / 2 : (2 - Math.pow(2, -20 * t + 10)) / 2),
  outBack: (t) => 1 + C3 * Math.pow(t - 1, 3) + C1 * Math.pow(t - 1, 2),
  inOutBack: (t) => (t < 0.5 ? (Math.pow(2 * t, 2) * ((C2 + 1) * 2 * t - C2)) / 2 : (Math.pow(2 * t - 2, 2) * ((C2 + 1) * (t * 2 - 2) + C2) + 2) / 2),
  outElastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * C4) + 1),
  outBounce,
};

export const isEasing = (value: unknown): value is EasingName => typeof value === "string" && (EASING_NAMES as readonly string[]).includes(value);

/** Applies an easing to t, clamping t to [0,1] first. */
export function ease(name: EasingName, t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return EASINGS[name](x);
}

export const easingId = (name: EasingName): number => Math.max(0, EASING_NAMES.indexOf(name));
