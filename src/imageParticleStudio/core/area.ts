/**
 * Area masks: which part of the picture an effect (emission, directional dispersion) takes its particles from.
 *
 * One function, `areaWeight`, defines every shape. The emitter calls it on the CPU while picking launch points, and the
 * renderer bakes it into a small texture for the dispersion shader, so what is highlighted on screen is what moves.
 * Coordinates are image space: u to the right, v down, both 0..1.
 */
import { AREA_GRID } from "./types";
import type { AreaMask } from "./types";

export const AREA_CELLS = AREA_GRID * AREA_GRID;
/** Length of the base64 text of a full paint grid. */
export const PAINT_CHARS = 4 * Math.ceil(AREA_CELLS / 3);

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a || 1e-6));
  return t * t * (3 - 2 * t);
};

export function encodePaint(grid: Uint8Array): string {
  if (!grid.some((v) => v > 0)) return "";
  let s = "";
  for (let i = 0; i < grid.length; i += 0x2000) s += String.fromCharCode(...grid.subarray(i, i + 0x2000));
  return btoa(s);
}

export function isPaintString(s: string): boolean {
  return s === "" || (s.length === PAINT_CHARS && /^[A-Za-z0-9+/]+={0,2}$/.test(s));
}

let lastText = "";
let lastGrid: Uint8Array = new Uint8Array(AREA_CELLS);
/** Decodes a paint string (the most recent one is cached: it is asked for once per particle while building a pool). */
export function decodePaint(text: string): Uint8Array {
  if (text === lastText) return lastGrid;
  const out = new Uint8Array(AREA_CELLS);
  if (text && isPaintString(text)) {
    const s = atob(text);
    for (let i = 0; i < AREA_CELLS && i < s.length; i++) out[i] = s.charCodeAt(i);
  }
  lastText = text;
  lastGrid = out;
  return out;
}

/** How far towards the area's side a point is: 0 on the opposite edge of the picture, 1 on the chosen edge. */
export function sideCoordinate(angle: number, u: number, v: number, aspect: number): number {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const reach = Math.max(0.2, Math.abs(aspect * dx) + Math.abs(dy));
  return clamp01((((u - 0.5) * 2 * aspect * dx + (1 - 2 * v) * dy) / reach) * 0.5 + 0.5);
}

/** Where the "one side" boundary lies along `sideCoordinate`, and how far the soft edge reaches either side of it. */
export function sideEdge(a: Pick<AreaMask, "coverage" | "softness">): { edge: number; soft: number } {
  const soft = Math.max(0.002, a.softness * 0.25);
  return { edge: (1 - a.coverage) * (1 + 2 * soft) - soft, soft };
}

/** Bilinear read of a paint grid at an image point, 0..1. */
export function samplePaint(grid: Uint8Array, u: number, v: number): number {
  const x = clamp01(u) * AREA_GRID - 0.5, y = clamp01(v) * AREA_GRID - 0.5;
  const x0 = Math.max(0, Math.floor(x)), y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(AREA_GRID - 1, x0 + 1), y1 = Math.min(AREA_GRID - 1, y0 + 1);
  const tx = clamp01(x - x0), ty = clamp01(y - y0);
  const top = grid[y0 * AREA_GRID + x0] * (1 - tx) + grid[y0 * AREA_GRID + x1] * tx;
  const bottom = grid[y1 * AREA_GRID + x0] * (1 - tx) + grid[y1 * AREA_GRID + x1] * tx;
  return (top * (1 - ty) + bottom * ty) / 255;
}

/** Strength (0..1) of the area at one image point. */
export function areaWeight(a: AreaMask, u: number, v: number, aspect: number): number {
  if (a.shape === "all") return 1;
  let w = 0;
  if (a.shape === "side") {
    const { edge, soft } = sideEdge(a);
    w = a.coverage <= 0 ? 0 : smooth(edge - soft, edge + soft, sideCoordinate(a.angle, u, v, aspect));
  } else if (a.shape === "circle") {
    const d = Math.hypot((u - a.x) * aspect, v - a.y);
    w = a.radius <= 0 ? 0 : 1 - smooth(a.radius * (1 - a.softness), a.radius * (1 + a.softness * 0.35) + 0.002, d);
  } else {
    w = samplePaint(decodePaint(a.paint), u, v);
  }
  return a.invert ? 1 - w : w;
}

/** Short string that changes exactly when the mask does (the paint grid is hashed). */
export function areaKey(a: AreaMask): string {
  if (a.shape === "all") return "all";
  const inv = a.invert ? "!" : "";
  if (a.shape === "side") return `${inv}side:${a.angle.toFixed(3)}:${a.coverage.toFixed(3)}:${a.softness.toFixed(3)}`;
  if (a.shape === "circle") return `${inv}circle:${a.x.toFixed(3)}:${a.y.toFixed(3)}:${a.radius.toFixed(3)}:${a.softness.toFixed(3)}`;
  let h = 2166136261;
  for (let i = 0; i < a.paint.length; i++) h = Math.imul(h ^ a.paint.charCodeAt(i), 16777619);
  return `${inv}paint:${a.paint.length}:${h >>> 0}`;
}

/** The mask as a `size`×`size` byte grid (row 0 = top of the picture), for the dispersion shader and the editor highlight. */
export function bakeArea(a: AreaMask, aspect: number, size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) out[j * size + i] = Math.round(areaWeight(a, (i + 0.5) / size, (j + 0.5) / size, aspect) * 255);
  }
  return out;
}

/**
 * One brush dab on a paint grid. The brush is round on the picture (not on the square grid): `radius` is a share of the image
 * height, so horizontal distances are scaled by the aspect. `erase` removes instead of adds.
 */
export function paintDab(grid: Uint8Array, u: number, v: number, radius: number, aspect: number, erase: boolean, hardness = 0.55): void {
  const r = Math.max(0.005, radius);
  const i0 = Math.max(0, Math.floor((u - r / aspect) * AREA_GRID) - 1), i1 = Math.min(AREA_GRID - 1, Math.ceil((u + r / aspect) * AREA_GRID) + 1);
  const j0 = Math.max(0, Math.floor((v - r) * AREA_GRID) - 1), j1 = Math.min(AREA_GRID - 1, Math.ceil((v + r) * AREA_GRID) + 1);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const d = Math.hypot(((i + 0.5) / AREA_GRID - u) * aspect, (j + 0.5) / AREA_GRID - v);
      const s = Math.round((1 - smooth(r * hardness, r, d)) * 255);
      if (s <= 0) continue;
      const k = j * AREA_GRID + i;
      grid[k] = erase ? Math.min(grid[k], 255 - s) : Math.max(grid[k], s);
    }
  }
}
