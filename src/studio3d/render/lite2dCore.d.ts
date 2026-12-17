/** Type declarations for lite2dCore.js (the shared Canvas 2D particle core). */
export type SpriteKind = "soft" | "hard" | "disc" | "ring" | "spark" | "square" | "diamond";

export interface CoreDepthCue { amount: number; size: number; opacity: number; brightness: number }
export interface CoreBeamResult { k: number; t: number }

/** Everything the core needs for one frame. Reuse one object between frames: nothing is copied. */
export interface CanvasFrame {
  n: number;
  pos: Float32Array; nrm: Float32Array; t: Float32Array; size: Float32Array; alpha: Float32Array; phase: Float32Array; layer: Uint8Array;
  vel?: Float32Array | null;
  /** Backing-store size and projection centre in pixels. */
  W: number; H: number; cx: number; cy: number;
  /** Camera: eye, right, up, forward (unit vectors, world space). */
  ex: number; ey: number; ez: number; rx: number; ry: number; rz: number; ux: number; uy: number; uz: number; fx: number; fy: number; fz: number;
  ortho: boolean; near: number;
  /** Pixels per world unit at depth 1 (perspective: H / (2·tan(fov/2))) or per unit (orthographic: H / visibleHeight). */
  ps: number;
  /** cos / sin of the roll about the view axis (1 / 0 for none). */
  rollC: number; rollS: number;
  focus: number; range: number;
  baseSize: number; sizeVar: number; sizeAtt: boolean; opacity: number; norm: number; colScale: number;
  edge: number; depthFade: number; depthColor: number; velColor: number;
  lighting: number; lx: number; ly: number; lz: number;
  softness: number; spriteKind: SpriteKind;
  layerSize: ArrayLike<number>; layerOpacity: ArrayLike<number>;
  /** 4 rows × 256 RGBA bytes (palette lookup). `lutId` must change whenever the contents do. */
  lut: ArrayLike<number>; lutId: number | string;
  /** Painter slices (1 = no depth ordering). */
  slices: number;
  time?: number; seed?: number; micro?: number;
  /** Optional per-particle multipliers and halo flags (Appearance subset). */
  apSize?: Float32Array | null; apAlpha?: Float32Array | null; halo?: Uint8Array | null; haloSize?: number; haloAmount?: number;
  depthCue?: CoreDepthCue | null; flicker?: number; pulse?: number; glint?: number;
  /** Optional light-beam reflection: write `out.k` (strength) and `out.t` (palette position). */
  beamFn?: ((i: number, x: number, y: number, z: number, out: CoreBeamResult) => void) | null;
}
export interface CoreStats { entries: number; drawn: number; groups: number; culled: number }
export interface CanvasCore { draw(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, f: CanvasFrame): CoreStats; stats: CoreStats; dispose(): void }
export function createCanvasCore(options?: { createCanvas?: (w: number, h: number) => unknown }): CanvasCore;
