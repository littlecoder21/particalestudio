/**
 * Formation: where each particle is when the image is dispersed, assembling or formed.
 *
 * The GPU (rendering/shaderChunks.ts, `formationTarget`) is the runtime. This is its line-for-line CPU mirror, used by
 * tests, by the UI's curve previews and by the exporter's static poster. Keep the two in step: a browser test reads the
 * simulation buffer back from the GPU and compares it against this file.
 */
import { EASINGS } from "./easing";
import type { EasingName } from "./easing";
import type { Formation, StaggerBy, Vec3 } from "../core/types";

export interface FormationParticle {
  /** Formed position (layer transform and depth already applied). */
  home: Vec3;
  rand: Vec3;
  group: number;
  luma: number;
  depth: number;
  edge: number;
}

export interface FormationEnv {
  aspect: number;
  /** 0 in 2D mode: scatter stays in the picture plane. */
  depthScatter: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const TAU = Math.PI * 2;

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Position in -1..1 space for the chosen scatter shape. */
export function scatterVector(shape: Formation["scatterShape"], r: Vec3, randomness: number): Vec3 {
  const [r0, r1, r2] = r;
  const rad = 1 + (r2 - 1) * randomness;
  switch (shape) {
    case "box": return [r0 * 2 - 1, r1 * 2 - 1, r2 * 2 - 1];
    case "plane": return [r0 * 2 - 1, r1 * 2 - 1, 0];
    case "disc": { const a = r0 * TAU, rr = Math.sqrt(r1); return [rr * Math.cos(a), rr * Math.sin(a), 0]; }
    case "shell": { const a = r0 * TAU, z = r1 * 2 - 1, s = Math.sqrt(Math.max(0, 1 - z * z)); return [s * Math.cos(a), s * Math.sin(a), z]; }
    default: { const a = r0 * TAU, z = r1 * 2 - 1, s = Math.sqrt(Math.max(0, 1 - z * z)); return [s * Math.cos(a) * rad, s * Math.sin(a) * rad, z * rad]; }
  }
}

export function staggerKey(by: StaggerBy, p: FormationParticle, env: FormationEnv, groupCount: number): number {
  switch (by) {
    case "x": return clamp01((p.home[0] / env.aspect) * 0.5 + 0.5);
    case "y": return clamp01(p.home[1] * 0.5 + 0.5);
    case "radial": return clamp01(Math.hypot(p.home[0], p.home[1]) / (1.2 * Math.max(1, env.aspect)));
    case "luma": return clamp01(p.luma);
    case "depth": return clamp01(p.depth);
    case "group": return (Math.floor(p.group) % Math.max(1, Math.round(groupCount))) / Math.max(1, Math.round(groupCount));
    case "edge": return clamp01(p.edge);
    default: return p.rand[0];
  }
}

/** Per-particle eased formation amount: 0 = dispersed, 1 = formed. */
export function localProgress(f: Pick<Formation, "stagger" | "staggerBy" | "groupCount" | "easing">, progress: number, p: FormationParticle, env: FormationEnv): number {
  const k = staggerKey(f.staggerBy, p, env, f.groupCount);
  const lp = clamp01(progress * (1 + f.stagger) - f.stagger * k);
  return EASINGS[f.easing as EasingName](lp);
}

const rotZ = (v: Vec3, a: number): Vec3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Where the particle should be, given its eased formation amount `e`. */
export function formationTarget(f: Formation, e: number, p: FormationParticle, env: FormationEnv): Vec3 {
  const S0 = scatterVector(f.scatterShape, p.rand, f.randomness);
  const S: Vec3 = [S0[0], S0[1], S0[2] * env.depthScatter];
  const H = p.home;
  const [r0, r1] = p.rand;
  const dirN = normalize([f.direction[0], f.direction[1], f.direction[2] * env.depthScatter]);
  const start = f.start;
  const str = f.strength;
  switch (f.mode) {
    case "assemble":
      return mix3([start[0] + S[0] * str, start[1] + S[1] * str, start[2] + S[2] * str], H, e);
    case "converge": {
      const k = 0.03 * str * f.randomness;
      return mix3([start[0] + S[0] * k, start[1] + S[1] * k, start[2] + S[2] * k], H, e);
    }
    case "explode": {
      const out = normalize([H[0] - start[0] + S[0] * f.randomness * 0.6, H[1] - start[1] + S[1] * f.randomness * 0.6, H[2] - start[2] + S[2] * f.randomness * 0.6]);
      const d = str * (0.6 + 0.8 * r0);
      return mix3([H[0] + out[0] * d, H[1] + out[1] * d, H[2] + out[2] * d], H, e);
    }
    case "expand": {
      const sc = 1 + str * (0.5 + r0 * f.randomness) + 0;
      const s = sc + (1 - sc) * e;
      return [start[0] + (H[0] - start[0]) * s, start[1] + (H[1] - start[1]) * s, start[2] + (H[2] - start[2]) * s];
    }
    case "compress": {
      const sc = Math.min(1, Math.max(0.02, 1 - 0.35 * str)) * (1 - 0.3 * f.randomness * r0);
      const s = sc + (1 - sc) * e;
      return [start[0] + (H[0] - start[0]) * s, start[1] + (H[1] - start[1]) * s, start[2] + (H[2] - start[2]) * s];
    }
    case "directional": {
      const d = str * (0.5 + f.randomness * r0);
      return mix3([H[0] - dirN[0] * d, H[1] - dirN[1] * d, H[2] - dirN[2] * d], H, e);
    }
    case "dissolve": {
      const d = str * (0.4 + 1.2 * r0 * f.randomness);
      const k = 0.25 * str * f.randomness;
      return mix3([H[0] + dirN[0] * d + S[0] * k, H[1] + dirN[1] * d + S[1] * k, H[2] + dirN[2] * d + S[2] * k], H, e);
    }
    case "flow": {
      const perp: Vec3 = [-dirN[1], dirN[0], 0];
      const inv = 1 - e;
      const along = str * (0.6 + 0.8 * r0 * f.randomness) * inv;
      const wig = Math.sin(e * TAU * Math.max(0.25, f.turns) + r1 * TAU) * inv * str * 0.35;
      return [H[0] - dirN[0] * along + perp[0] * wig + S[0] * 0.35 * str * inv * f.randomness, H[1] - dirN[1] * along + perp[1] * wig + S[1] * 0.35 * str * inv * f.randomness, H[2] - dirN[2] * along + S[2] * 0.35 * str * inv * f.randomness];
    }
    case "spiral": {
      const c = start;
      const d: Vec3 = [H[0] - c[0], H[1] - c[1], H[2] - c[2]];
      const ang = (1 - e) * f.turns * TAU * (0.6 + 0.4 * r1);
      const sc = 1 + str * 0.5 * (0.5 + r0 * f.randomness) * (1 - e);
      const r = rotZ([d[0] * sc, d[1] * sc, d[2] * sc], ang);
      return [c[0] + r[0], c[1] + r[1], c[2] + r[2] + S[2] * str * 0.3 * (1 - e)];
    }
  }
}

/** Alpha multiplier while dispersed (the "fade" control). */
export const formationAlpha = (f: Pick<Formation, "fade">, e: number): number => 1 - f.fade * (1 - e);
