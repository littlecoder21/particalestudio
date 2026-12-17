/**
 * Renderer-independent project settings.
 *
 * Both rendering engines read the SAME project (formation, palette, look, appearance, behaviours, camera,
 * interaction). The only thing that is renderer specific is this small block, which is stored in the project so a
 * switch between engines never loses a setting: every value below is preserved even while the other engine is
 * active and does not use it.
 */

/** Smallest particle count the studio accepts (the old floor was 1,000 in files, 2,000 in the slider). */
export const MIN_PARTICLES = 100;

export type RenderEngine = "canvas" | "webgl";
export type QualityMode = "auto" | "performance" | "quality";
export type SpriteChoice = "auto" | "square" | "disc" | "soft";
export type DepthSort = "auto" | "off" | "on";
export type BloomChoice = "auto" | "off" | "low" | "high";
export type SimChoice = "auto" | "fast" | "accurate";

export interface CanvasEngineSettings {
  /** 0 = draw every particle. Otherwise draws only the first N (formations are shuffled, so this is a fair subsample). */
  maxDrawn: number;
  /** 0 = automatic. Upper bound for devicePixelRatio. */
  dprCap: number;
  sprite: SpriteChoice;
  depthSort: DepthSort;
  /** Static rotation about the view axis (Z), degrees. */
  roll: number;
  /** Continuous rotation about the view axis, degrees per second. */
  rollSpeed: number;
}
export interface WebGLEngineSettings {
  /** 0 = automatic, otherwise a fixed fraction of the device resolution (0.4 – 1). */
  resolutionScale: number;
  /** 0 = automatic. Upper bound for devicePixelRatio. */
  dprCap: number;
  bloom: BloomChoice;
  simulation: SimChoice;
}
export interface RenderSettings {
  engine: RenderEngine;
  mode: QualityMode;
  canvas: CanvasEngineSettings;
  webgl: WebGLEngineSettings;
}

export const DEFAULT_CANVAS: CanvasEngineSettings = { maxDrawn: 0, dprCap: 0, sprite: "auto", depthSort: "auto", roll: 0, rollSpeed: 0 };
export const DEFAULT_WEBGL: WebGLEngineSettings = { resolutionScale: 0, dprCap: 0, bloom: "auto", simulation: "auto" };

export const defaultRenderSettings = (): RenderSettings => ({ engine: "webgl", mode: "auto", canvas: { ...DEFAULT_CANVAS }, webgl: { ...DEFAULT_WEBGL } });
export const cloneRenderSettings = (r: RenderSettings): RenderSettings => ({ ...r, canvas: { ...r.canvas }, webgl: { ...r.webgl } });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const pick = <T extends string>(v: unknown, ok: readonly T[], d: T): T => (typeof v === "string" && (ok as readonly string[]).includes(v) ? (v as T) : d);

/**
 * Accepts anything (a missing block in an old project, a partial block, hostile JSON) and returns a complete,
 * clamped RenderSettings. Projects saved before the dual engine existed have no `render` block and keep using WebGL.
 */
export function normalizeRenderSettings(raw: unknown): RenderSettings {
  const base = defaultRenderSettings();
  if (!isObj(raw)) return base;
  const c = isObj(raw.canvas) ? raw.canvas : {}, g = isObj(raw.webgl) ? raw.webgl : {};
  return {
    engine: pick(raw.engine, ["canvas", "webgl"] as const, base.engine),
    mode: pick(raw.mode, ["auto", "performance", "quality"] as const, base.mode),
    canvas: {
      maxDrawn: Math.round(num(c.maxDrawn, 0, 0, 400000)),
      dprCap: num(c.dprCap, 0, 0, 4),
      sprite: pick(c.sprite, ["auto", "square", "disc", "soft"] as const, "auto"),
      depthSort: pick(c.depthSort, ["auto", "off", "on"] as const, "auto"),
      roll: num(c.roll, 0, -180, 180),
      rollSpeed: num(c.rollSpeed, 0, -90, 90),
    },
    webgl: {
      resolutionScale: num(g.resolutionScale, 0, 0, 1),
      dprCap: num(g.dprCap, 0, 0, 4),
      bloom: pick(g.bloom, ["auto", "off", "low", "high"] as const, "auto"),
      simulation: pick(g.simulation, ["auto", "fast", "accurate"] as const, "auto"),
    },
  };
}

/** Log-scale slider helpers so 100 … 400,000 particles are all comfortable to reach with one control. */
export const countToSlider = (count: number, max: number) => Math.round((Math.log(Math.max(MIN_PARTICLES, count) / MIN_PARTICLES) / Math.log(Math.max(MIN_PARTICLES * 2, max) / MIN_PARTICLES)) * 1000);
export function sliderToCount(slider: number, max: number): number {
  const raw = MIN_PARTICLES * Math.pow(Math.max(MIN_PARTICLES * 2, max) / MIN_PARTICLES, Math.min(1, Math.max(0, slider / 1000)));
  const step = raw < 1000 ? 10 : raw < 10000 ? 100 : 1000;
  return Math.min(max, Math.max(MIN_PARTICLES, Math.round(raw / step) * step));
}
