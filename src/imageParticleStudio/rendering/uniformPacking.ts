/**
 * Packs project objects into the flat Float32Arrays the shaders read. Pure functions over preallocated arrays: nothing is
 * allocated per frame and everything is testable in Node.
 */
import { DEFORMER_TYPES, EMIT_DIRECTIONS, EMIT_STYLES, FORCE_TYPES, INTERACTION_MODES } from "../core/types";
import type { Deformer, Emitter, ForceField, InteractionMode } from "../core/types";
import { emitterDirection } from "../core/emitter";
import { MAX_BURSTS, MAX_DEFORMERS, MAX_FORCES, MAX_PALETTE, MAX_POINTERS } from "./shaderChunks";

export const DEFORMER_ID: Record<string, number> = Object.fromEntries(DEFORMER_TYPES.map((t, i) => [t, i]));
export const FORCE_ID: Record<string, number> = Object.fromEntries(FORCE_TYPES.map((t, i) => [t, i]));
export const INTERACTION_ID: Record<string, number> = Object.fromEntries(INTERACTION_MODES.map((t, i) => [t, i]));
export const interactionId = (m: InteractionMode): number => INTERACTION_ID[m] ?? 0;

export interface DeformerPack { n: number; A: Float32Array; B: Float32Array; C: Float32Array; D: Float32Array; E: Float32Array }
export const createDeformerPack = (): DeformerPack => ({
  n: 0, A: new Float32Array(MAX_DEFORMERS * 4), B: new Float32Array(MAX_DEFORMERS * 4), C: new Float32Array(MAX_DEFORMERS * 4),
  D: new Float32Array(MAX_DEFORMERS * 4), E: new Float32Array(MAX_DEFORMERS * 4),
});

/** A = (type, strength, frequency, amplitude) · B = (speed, phase, radius, falloff) · C = (direction.xyz, scale) · D = (offset.xyz, distortion) · E = (iterations). */
export function packDeformers(list: readonly Deformer[], out: DeformerPack): void {
  let n = 0;
  for (const d of list) {
    if (!d.enabled || n >= MAX_DEFORMERS) continue;
    const o = n * 4;
    out.A[o] = DEFORMER_ID[d.type] ?? 0; out.A[o + 1] = d.strength; out.A[o + 2] = d.frequency; out.A[o + 3] = d.amplitude;
    out.B[o] = d.speed; out.B[o + 1] = d.phase; out.B[o + 2] = d.radius; out.B[o + 3] = d.falloff;
    out.C[o] = d.direction[0]; out.C[o + 1] = d.direction[1]; out.C[o + 2] = d.direction[2]; out.C[o + 3] = d.scale;
    out.D[o] = d.offset[0]; out.D[o + 1] = d.offset[1]; out.D[o + 2] = d.offset[2]; out.D[o + 3] = d.distortion;
    out.E[o] = d.iterations; out.E[o + 1] = 0; out.E[o + 2] = 0; out.E[o + 3] = 0;
    n++;
  }
  out.n = n;
}

export interface ForcePack { n: number; A: Float32Array; B: Float32Array; C: Float32Array; D: Float32Array }
export const createForcePack = (): ForcePack => ({
  n: 0, A: new Float32Array(MAX_FORCES * 4), B: new Float32Array(MAX_FORCES * 4), C: new Float32Array(MAX_FORCES * 4), D: new Float32Array(MAX_FORCES * 4),
});

/** A = (type, strength, radius, falloff) · B = (position.xyz, speed) · C = (direction.xyz, influence) · D = (animAmount, animSpeed, animPhase, scale). */
export function packForces(list: readonly ForceField[], out: ForcePack): void {
  let n = 0;
  for (const f of list) {
    if (!f.enabled || n >= MAX_FORCES) continue;
    const o = n * 4;
    out.A[o] = FORCE_ID[f.type] ?? 0; out.A[o + 1] = f.strength; out.A[o + 2] = f.radius; out.A[o + 3] = f.falloff;
    out.B[o] = f.position[0]; out.B[o + 1] = f.position[1]; out.B[o + 2] = f.position[2]; out.B[o + 3] = f.speed;
    out.C[o] = f.direction[0]; out.C[o + 1] = f.direction[1]; out.C[o + 2] = f.direction[2]; out.C[o + 3] = f.influence;
    out.D[o] = f.animAmount; out.D[o + 1] = f.animSpeed; out.D[o + 2] = f.animPhase; out.D[o + 3] = f.scale;
    n++;
  }
  out.n = n;
}

/** Number of vec4 uniforms the emitter shader reads (`uEm[]`). */
export const EMIT_UNIFORM_VEC4 = 11;
export const createEmitterPack = (): Float32Array => new Float32Array(EMIT_UNIFORM_VEC4 * 4);

export interface EmitterPackOptions {
  is3d: boolean;
  /** Layer formation progress 0..1: dust only streams once the image has (mostly) formed. */
  formation: number;
  /** Pool seed (the layer's sampling seed). */
  seed: number;
}

const smooth01 = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Packs an emitter into the layout documented at EMIT_VS (see shaders.ts):
 * 0 (style, life, lifeVariation, period) · 1 (wave, delay, ramp, prewarm) · 2 (intensity, -, directionMode, reverse) ·
 * 3 (direction.xyz, spread) · 4 (reach, speedVariation, drag, gravity) · 5 (wind.xyz, swirl) · 6 (turbulence, scale, jitter, streak) ·
 * 7 (size, start, end, variation) · 8 (opacity, fadeIn, fadeOut, twinkle) · 9 (tint.rgb, tintAmount) · 10 (seed, is3d, -, -).
 */
export function packEmitter(e: Emitter, o: EmitterPackOptions, out: Float32Array): void {
  const set = (i: number, a: number, b: number, c: number, d: number) => { out[i * 4] = a; out[i * 4 + 1] = b; out[i * 4 + 2] = c; out[i * 4 + 3] = d; };
  const dir = emitterDirection(e, o.is3d);
  const tint = parseColor(e.tint, [1, 1, 1]);
  const gate = o.formation >= 0.999 ? 1 : smooth01(0.5, 1, o.formation);
  set(0, Math.max(0, EMIT_STYLES.indexOf(e.style)), e.life, e.lifeVariation, e.period);
  set(1, e.wave, e.delay, e.ramp, e.prewarm ? 1 : 0);
  set(2, Math.min(1, Math.max(0, e.intensity)) * gate, 0, Math.max(0, EMIT_DIRECTIONS.indexOf(e.direction)), e.reverse ? 1 : 0);
  set(3, dir[0], dir[1], dir[2], Math.min(Math.PI, Math.max(0, e.spread)));
  set(4, e.reach, e.speedVariation, e.drag, e.gravity);
  set(5, e.wind[0], e.wind[1], o.is3d ? e.wind[2] : 0, e.swirl);
  set(6, e.turbulence, e.turbulenceScale, e.jitter, e.streak);
  set(7, e.size, e.sizeStart, e.sizeEnd, e.sizeVariation);
  set(8, e.opacity, e.fadeIn, e.fadeOut, e.twinkle);
  set(9, tint[0], tint[1], tint[2], e.tintAmount);
  set(10, (Math.abs(o.seed) % 997) + 0.37, o.is3d ? 1 : 0, 1, 0);
}

/** Pointer state as the simulation shader reads it. Filled by interaction/PointerInteraction. */
export interface PointerSnapshot {
  count: number;
  /** xyz = world position on the interaction plane, w = presence 0..1 */
  pos: Float32Array;
  /** xyz = smoothed world velocity, w = pressed (1/0) */
  vel: Float32Array;
  /** xyz = burst centre, w = age in seconds (< 0 = unused) */
  bursts: Float32Array;
}

export function createPointerSnapshot(): PointerSnapshot {
  const bursts = new Float32Array(MAX_BURSTS * 4);
  for (let i = 0; i < MAX_BURSTS; i++) bursts[i * 4 + 3] = -1;
  return { count: 0, pos: new Float32Array(MAX_POINTERS * 4), vel: new Float32Array(MAX_POINTERS * 4), bursts };
}

export function parseColor(hex: string, fallback: [number, number, number] = [1, 1, 1]): [number, number, number] {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function packPalette(colors: readonly string[], out: Float32Array): number {
  const list = colors.length ? colors : ["#ffffff"];
  const n = Math.min(MAX_PALETTE, list.length);
  for (let i = 0; i < MAX_PALETTE; i++) {
    const c = parseColor(list[Math.min(i, n - 1)]);
    out[i * 3] = c[0]; out[i * 3 + 1] = c[1]; out[i * 3 + 2] = c[2];
  }
  return n;
}

/** Direction towards the light for an azimuth (around +y, 0 = towards the camera) and an elevation. */
export function lightVector(azimuth: number, elevation: number): [number, number, number] {
  const ce = Math.cos(elevation);
  return [ce * Math.sin(azimuth), Math.sin(elevation), ce * Math.cos(azimuth)];
}

export const SHAPE_ID: Record<string, number> = { circle: 0, dust: 1, point: 2, square: 3, rect: 4, diamond: 5, cross: 6, star: 7, custom: 8, procedural: 9 };
export const COLOR_MODE_ID: Record<string, number> = { original: 0, mono: 1, palette: 2, gradient: 3, random: 4, brightness: 5, depth: 6, position: 7, quantize: 8 };
