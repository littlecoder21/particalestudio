/**
 * What each rendering engine can do. Used by the studio to tell the user, per project, which of the features
 * they are USING are reduced or unavailable in the active engine and why. Nothing here ever edits the project:
 * unsupported settings are kept as they are and simply not drawn by that engine.
 */
import type { Project3D } from "../types";
import type { RenderEngine } from "./settings";

export type Support = "full" | "partial" | "none";
export interface Capability { id: string; label: string; canvas: Support; webgl: Support; why?: string; used: (ctx: UsageContext) => boolean }
export interface UsageContext { project: Pick<Project3D, "look" | "beams" | "count" | "layers" | "behaviors" | "deformers">; ap: Float32Array | null; settings?: { roll: number; rollSpeed: number } }

const A = (ctx: UsageContext, slot: number, lane: number) => (ctx.ap ? ctx.ap[slot * 4 + lane] : 0);
const apOn = (ctx: UsageContext) => A(ctx, 0, 0) > 0.5;

export const ENGINE_SUMMARY: Record<RenderEngine, { title: string; lines: string[] }> = {
  canvas: {
    title: "2D Canvas",
    lines: ["Mathematical 3D projection with real perspective, depth-aware size and opacity.", "Lightweight sprite rendering with directional lighting and depth shading.", "Same simulation, interaction, camera and animation as WebGL.", "Small, fast and dependency-free: ideal for hero backgrounds and decorative objects."],
  },
  webgl: {
    title: "WebGL",
    lines: ["GPU point-sprite rendering for very large particle counts.", "Advanced shaders: the complete Appearance engine.", "HDR bloom chain, film grain and cinematic post-processing.", "Adaptive resolution that keeps the scene smooth."],
  },
};

export const CAPABILITIES: Capability[] = [
  { id: "shared", label: "Formations, layers, text, presets, timeline", canvas: "full", webgl: "full", used: () => false },
  { id: "motion", label: "Behaviours, deformers, pointer forces, bursts", canvas: "full", webgl: "full", used: () => false },
  { id: "colour", label: "Palettes, depth colour, edge brightness, surface lighting", canvas: "full", webgl: "full", used: () => false },
  { id: "shapes", label: "Particle shapes (soft, hard, ring, spark, square, diamond)", canvas: "full", webgl: "full", used: () => false },
  { id: "beams", label: "Light beams", canvas: "full", webgl: "full", why: "Reflected per particle with the same maths as the WebGL vertex stage.", used: (c) => c.project.beams.some((b) => b.enabled) },
  { id: "trails", label: "Trails", canvas: "full", webgl: "full", why: "A fading frame buffer; cost is one fill per frame.", used: (c) => c.project.look.trails > 0.01 },
  { id: "vignette", label: "Vignette", canvas: "full", webgl: "full", used: (c) => c.project.look.vignette > 0.01 },
  { id: "bloom", label: "Glow (bloom)", canvas: "partial", webgl: "full", why: "Canvas 2D draws a soft quarter-resolution glow. WebGL runs an HDR dual-Kawase bloom chain.", used: (c) => c.project.look.glow > 0.01 },
  { id: "tone", label: "Exposure and HDR tone mapping", canvas: "partial", webgl: "full", why: "Canvas 2D applies exposure as colour gain on an 8-bit surface; WebGL tone-maps a half-float HDR buffer.", used: () => true },
  { id: "grain", label: "Film grain", canvas: "none", webgl: "full", why: "Grain is a per-pixel pass. The setting is kept and is drawn when you switch to WebGL.", used: (c) => c.project.look.grain > 0.01 },
  { id: "velocity", label: "Speed colour shift and streaks", canvas: "partial", webgl: "full", why: "Canvas 2D shifts colour with speed but does not stretch sprites into streaks.", used: (c) => c.project.look.velocityStretch > 0.01 || c.project.look.velocityColor > 0.01 },
  { id: "spin", label: "Particle spin", canvas: "none", webgl: "full", why: "Sprites are drawn axis-aligned in Canvas 2D (round shapes look identical).", used: (c) => Math.abs(c.project.look.spin) > 0.01 && c.project.look.shape !== "soft" && c.project.look.shape !== "hard" && c.project.look.shape !== "ring" },
  { id: "ap-core", label: "Appearance: core size, brightness, class mix, halos, depth cues, flicker, pulse", canvas: "partial", webgl: "full", why: "These parts of the Appearance engine are evaluated on the CPU in Canvas 2D from the same settings.", used: apOn },
  { id: "ap-forms", label: "Appearance: particle forms (petals, filaments, sparks)", canvas: "none", webgl: "full", why: "Forms are drawn by a fragment shader. Switch to WebGL to see them; the settings are preserved.", used: (c) => A(c, 13, 1) > 0.5 },
  { id: "ap-structure", label: "Appearance: structure (edge glow, interior patterns, colour ramps, waves, reveal)", canvas: "none", webgl: "full", why: "Structure effects need the per-particle shader. Switch to WebGL; nothing is deleted.", used: (c) => A(c, 16, 0) > 0.5 },
  { id: "ap-colour", label: "Appearance: colour response, hue and tint", canvas: "none", webgl: "full", why: "Tinting rewrites colours per particle in the shader. Preserved and applied in WebGL.", used: (c) => A(c, 11, 1) > 0.5 || A(c, 11, 3) > 0 || A(c, 12, 3) > 0 },
  { id: "roll", label: "Roll (rotation about the view axis)", canvas: "full", webgl: "none", why: "Roll is a Canvas 2D setting; the WebGL orbit camera has no roll. It is stored and applied whenever Canvas 2D is active.", used: (c) => !!c.settings && (Math.abs(c.settings.roll) > 0.01 || Math.abs(c.settings.rollSpeed) > 0.01) },
  { id: "scale", label: "Very large particle counts (over about 30,000)", canvas: "partial", webgl: "full", why: "Canvas 2D is CPU-bound and is meant for hundreds to a few thousand particles. WebGL scales to hundreds of thousands.", used: (c) => c.project.count > 30000 },
];

export interface CompatibilityItem { id: string; label: string; support: Support; why?: string }
/** Features this project uses that the given engine only partly supports or cannot draw. */
export function compatibility(engine: RenderEngine, ctx: UsageContext): CompatibilityItem[] {
  const out: CompatibilityItem[] = [];
  for (const c of CAPABILITIES) {
    const support = engine === "canvas" ? c.canvas : c.webgl;
    if (support === "full" || !c.used(ctx)) continue;
    out.push({ id: c.id, label: c.label, support, why: c.why });
  }
  return out;
}
/** True when every feature the project uses is fully supported by the engine. */
export const isFullySupported = (engine: RenderEngine, ctx: UsageContext) => compatibility(engine, ctx).length === 0;
