import {
  defaultAppearance, defaultBackground, defaultCamera, defaultDeformer, defaultDepth, defaultEnvironment, defaultForce, defaultFormation, defaultInteraction,
  defaultLight, defaultMorph, defaultMotion, defaultPhysics, defaultProject, defaultRender, defaultSampling, defaultTimeline, makeLayer, newId,
} from "./defaults";
import { deformerParam, forceParam, globalParam, layerParam, readParam, resolveParam } from "./params";
import {
  AREA_SHAPES, COLOR_MODES, DEFORMER_TYPES, DISPERSE_STYLES, DEPTH_METHODS, EMIT_BLENDS, EMIT_DIRECTIONS, EMIT_SOURCES, EMIT_STYLES, FORCE_TYPES, FORMATION_MODES, INTERACTION_MODES, MORPH_MAPPINGS, MORPH_PATHS, SCATTER_SHAPES, SHAPES, STAGGER_BY,
  TRIGGER_ACTIONS, TRIGGER_EVENTS,
} from "./types";
import type { AnimLayer, ImageAsset, ImageProject, Keyframe, Layer, Track, Trigger, Vec3 } from "./types";
import { EASING_NAMES, isEasing } from "../animation/easing";
import { isPaintString } from "./area";

const HEX = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS = new Set(["mono", "color", "color2", "hazeColor", "fogColor", "tint"]);
const BIG = 1e6;

/** Allowed string values, by path relative to the object being normalised. */
const ENUMS: Record<string, readonly string[]> = {
  "sampling.background.mode": ["none", "alpha", "border", "dark", "light"],
  "appearance.shape": SHAPES,
  "appearance.colorMode": COLOR_MODES,
  "appearance.blend": ["alpha", "additive"],
  "depth.method": DEPTH_METHODS,
  "formation.mode": FORMATION_MODES,
  "formation.staggerBy": STAGGER_BY,
  "formation.scatterShape": SCATTER_SHAPES,
  "formation.easing": EASING_NAMES,
  "emitter.style": EMIT_STYLES,
  "emitter.direction": EMIT_DIRECTIONS,
  "emitter.source": EMIT_SOURCES,
  "emitter.blend": EMIT_BLENDS,
  "emitter.area.shape": AREA_SHAPES,
  "environment.dispersion.style": DISPERSE_STYLES,
  "environment.dispersion.area.shape": AREA_SHAPES,
  "morph.mapping": MORPH_MAPPINGS,
  "morph.path": MORPH_PATHS,
};

type RangeFn = (path: string) => { min: number; max: number } | undefined;

function fit(def: unknown, input: unknown, path: string, range: RangeFn): unknown {
  if (typeof def === "number") {
    if (typeof input !== "number" || !Number.isFinite(input)) return def;
    const r = range(path);
    return r ? Math.min(r.max, Math.max(r.min, input)) : Math.min(BIG, Math.max(-BIG, input));
  }
  if (typeof def === "boolean") return typeof input === "boolean" ? input : def;
  if (typeof def === "string") {
    if (typeof input !== "string") return def;
    const key = path.slice(path.lastIndexOf(".") + 1);
    const allowed = ENUMS[path];
    if (allowed) return allowed.includes(input) ? input : def;
    if (COLOR_KEYS.has(key)) return HEX.test(input) ? input.toLowerCase() : def;
    if (key === "paint") return isPaintString(input) ? input : def;
    if (key === "customShapeUrl") return input === "" || input.startsWith("data:image/") ? input : def;
    return input.slice(0, 200);
  }
  if (Array.isArray(def)) {
    if (def.length === 3 && typeof def[0] === "number") {
      if (!Array.isArray(input) || input.length !== 3) return [...def];
      return [0, 1, 2].map((i) => fit(def[i], input[i], `${path}.${i}`, range));
    }
    if (typeof def[0] === "string") {
      const list = Array.isArray(input) ? input.filter((c): c is string => typeof c === "string" && HEX.test(c)).slice(0, 12) : [];
      return list.length >= 2 ? list.map((c) => c.toLowerCase()) : [...def];
    }
    return [...def];
  }
  if (def && typeof def === "object") {
    const src = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(def)) out[key] = fit((def as Record<string, unknown>)[key], Object.prototype.hasOwnProperty.call(src, key) ? src[key] : undefined, path ? `${path}.${key}` : key, range);
    return out;
  }
  return def;
}

const asString = (v: unknown, fallback: string, max = 120) => (typeof v === "string" && v ? v.slice(0, max) : fallback);
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown, fallback: number, min: number, max: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

function normalizeAssets(input: unknown): ImageAsset[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: ImageAsset[] = [];
  for (const raw of input.slice(0, 64)) {
    const a = asObject(raw);
    const dataUrl = typeof a.dataUrl === "string" && a.dataUrl.startsWith("data:image/") ? a.dataUrl : "";
    const id = asString(a.id, "");
    if (!id || !dataUrl || seen.has(id)) continue;
    seen.add(id);
    const kind = a.kind === "text" || a.kind === "shape" ? a.kind : "image";
    const asset: ImageAsset = { id, name: asString(a.name, "Image"), kind, width: Math.round(num(a.width, 1, 1, 16384)), height: Math.round(num(a.height, 1, 1, 16384)), dataUrl };
    if (typeof a.depthUrl === "string" && a.depthUrl.startsWith("data:image/")) asset.depthUrl = a.depthUrl;
    const spec = asObject(a.spec);
    if (kind === "text" && typeof asObject(spec.text).value === "string") {
      const t = asObject(spec.text);
      asset.spec = { text: { value: String(t.value).slice(0, 200), font: asString(t.font, "sans-serif", 80), weight: Math.round(num(t.weight, 700, 100, 900)) } };
    } else if (kind === "shape") {
      const k = asObject(spec.shape).kind;
      const kinds = ["circle", "ring", "heart", "star", "spiral", "grid", "triangle", "burst"];
      asset.spec = { shape: { kind: (typeof k === "string" && kinds.includes(k) ? k : "circle") as "circle" } };
    }
    out.push(asset);
  }
  return out;
}

function normalizeLayer(raw: unknown, assetIds: Set<string>): Layer {
  const src = asObject(raw);
  const base = makeLayer(asString(src.name, "Layer"), []);
  base.id = asString(src.id, base.id, 64);
  const range: RangeFn = (p) => layerParam(p);
  const out = fit(base, { ...src, id: base.id, assets: undefined, deformers: undefined }, "", range) as Layer;
  out.id = base.id;
  out.name = asString(src.name, "Layer");
  out.group = typeof src.group === "string" ? src.group.slice(0, 60) : "";
  out.assets = Array.isArray(src.assets) ? src.assets.filter((a): a is string => typeof a === "string" && assetIds.has(a)).slice(0, 32) : [];
  const defs = Array.isArray(src.deformers) ? src.deformers.slice(0, 16) : [];
  out.deformers = defs.map((d) => {
    const dd = asObject(d);
    const type = DEFORMER_TYPES.includes(dd.type as never) ? (dd.type as (typeof DEFORMER_TYPES)[number]) : "waveH";
    const baseDef = defaultDeformer(type);
    const fitted = fit(baseDef, { ...dd, type }, "", (p) => deformerParam(p)) as ReturnType<typeof defaultDeformer>;
    fitted.id = asString(dd.id, baseDef.id, 64);
    fitted.type = type;
    return fitted;
  });
  if (out.sampling.minSize > out.sampling.maxSize) [out.sampling.minSize, out.sampling.maxSize] = [out.sampling.maxSize, out.sampling.minSize];
  if (out.depth.rangeMin > out.depth.rangeMax) [out.depth.rangeMin, out.depth.rangeMax] = [out.depth.rangeMax, out.depth.rangeMin];
  return out;
}

function normalizeKeys(raw: unknown): Keyframe[] {
  if (!Array.isArray(raw)) return [];
  const keys: Keyframe[] = [];
  for (const k of raw.slice(0, 512)) {
    const o = asObject(k);
    if (typeof o.t !== "number" || !Number.isFinite(o.t) || typeof o.v !== "number" || !Number.isFinite(o.v)) continue;
    keys.push({ t: Math.max(0, o.t), v: o.v, ease: isEasing(o.ease) ? o.ease : "inOutCubic" });
  }
  return keys.sort((a, b) => a.t - b.t);
}

function normalizeTimeline(raw: unknown, project: ImageProject): ImageProject["timeline"] {
  const src = asObject(raw);
  const base = defaultTimeline();
  const loops = ["none", "loop", "pingpong"];
  const layers: AnimLayer[] = [];
  for (const l of (Array.isArray(src.layers) ? src.layers : []).slice(0, 32)) {
    const o = asObject(l);
    const tracks: Track[] = [];
    for (const t of (Array.isArray(o.tracks) ? o.tracks : []).slice(0, 128)) {
      const to = asObject(t);
      const path = typeof to.path === "string" ? to.path : "";
      if (!resolveParam(path) || readParam(project, path) === undefined) continue;
      tracks.push({ id: asString(to.id, newId("tk"), 64), path, enabled: to.enabled !== false, keys: normalizeKeys(to.keys) });
    }
    layers.push({
      id: asString(o.id, newId("al"), 64), name: asString(o.name, "Animation"), enabled: o.enabled !== false, weight: num(o.weight, 1, 0, 1),
      blend: o.blend === "additive" ? "additive" : "override", delay: num(o.delay, 0, 0, 600), speed: num(o.speed, 1, -8, 8),
      loop: loops.includes(o.loop as string) ? (o.loop as "none") : "none", repeat: Math.round(num(o.repeat, 0, 0, 1000)), reverse: o.reverse === true,
      duration: num(o.duration, 4, 0.05, 600), tracks,
    });
  }
  const layerIds = new Set(layers.map((l) => l.id));
  const triggers: Trigger[] = [];
  for (const t of (Array.isArray(src.triggers) ? src.triggers : []).slice(0, 32)) {
    const o = asObject(t);
    triggers.push({
      id: asString(o.id, newId("tr"), 64),
      event: TRIGGER_EVENTS.includes(o.event as never) ? (o.event as Trigger["event"]) : "load",
      action: TRIGGER_ACTIONS.includes(o.action as never) ? (o.action as Trigger["action"]) : "play",
      layerId: typeof o.layerId === "string" && layerIds.has(o.layerId) ? o.layerId : "",
    });
  }
  return {
    duration: num(src.duration, base.duration, 0.5, 600), speed: num(src.speed, 1, 0.05, 8), loop: loops.includes(src.loop as string) ? (src.loop as "loop") : base.loop,
    autoplay: src.autoplay === true, layers, triggers,
  };
}

/** Turns anything (old saves, hand-edited JSON, hostile input) into a complete, in-range project. */
export function normalizeProject(input: unknown): ImageProject {
  const src = asObject(input);
  const mode = src.mode === "3d" ? "3d" : "2d";
  const project = defaultProject(mode);
  project.name = asString(src.name, project.name);
  project.assets = normalizeAssets(src.assets);
  const assetIds = new Set(project.assets.map((a) => a.id));
  const rawLayers = Array.isArray(src.layers) ? src.layers.slice(0, 24) : [];
  const seen = new Set<string>();
  project.layers = rawLayers.map((l) => normalizeLayer(l, assetIds)).filter((l) => (seen.has(l.id) ? false : (seen.add(l.id), true)));
  project.activeLayer = typeof src.activeLayer === "string" && seen.has(src.activeLayer) ? src.activeLayer : (project.layers[0]?.id ?? "");

  const globalRange: RangeFn = (p) => globalParam(p);
  project.physics = fit(defaultPhysics(), src.physics, "physics", globalRange) as ImageProject["physics"];
  project.interaction = fit(defaultInteraction(), src.interaction, "interaction", globalRange) as ImageProject["interaction"];
  if (!INTERACTION_MODES.includes(project.interaction.mode)) project.interaction.mode = "repel";
  project.interaction.maxPointers = Math.round(Math.min(5, Math.max(1, project.interaction.maxPointers)));
  project.camera = fit(defaultCamera(mode), src.camera, "camera", globalRange) as ImageProject["camera"];
  if (project.camera.projection !== "perspective" && project.camera.projection !== "orthographic") project.camera.projection = mode === "2d" ? "orthographic" : "perspective";
  project.light = fit(defaultLight(), src.light, "light", globalRange) as ImageProject["light"];
  project.environment = fit(defaultEnvironment(), src.environment, "environment", globalRange) as ImageProject["environment"];
  project.background = fit(defaultBackground(), src.background, "background", globalRange) as ImageProject["background"];
  if (!["solid", "gradient", "transparent"].includes(project.background.mode)) project.background.mode = "solid";
  project.render = fit(defaultRender(), src.render, "render", globalRange) as ImageProject["render"];
  if (!["low", "medium", "high", "ultra", "custom"].includes(project.render.quality)) project.render.quality = "high";
  project.render.particleCap = Math.round(Math.min(2_000_000, Math.max(5000, project.render.particleCap)));
  project.render.renderScale = Math.min(2, Math.max(0.25, project.render.renderScale));
  project.render.targetFps = Math.min(120, Math.max(20, project.render.targetFps));

  const forces = Array.isArray(src.forces) ? src.forces.slice(0, 12) : [];
  project.forces = forces.map((f) => {
    const o = asObject(f);
    const type = FORCE_TYPES.includes(o.type as never) ? (o.type as (typeof FORCE_TYPES)[number]) : "wind";
    const base = defaultForce(type);
    const fitted = fit(base, { ...o, type }, "", (p) => forceParam(p)) as ReturnType<typeof defaultForce>;
    fitted.id = asString(o.id, base.id, 64);
    fitted.type = type;
    return fitted;
  });
  project.timeline = normalizeTimeline(src.timeline, project);
  return project;
}

export const serializeProject = (project: ImageProject): string => JSON.stringify(project);

export function parseProject(json: string): ImageProject {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  const o = asObject(data);
  if (typeof o.version === "number" && o.version > 1) throw new Error("This project was made with a newer version of Image Particle Studio.");
  return normalizeProject(data);
}

export const cloneProject = (project: ImageProject): ImageProject => normalizeProject(JSON.parse(JSON.stringify(project)));

export const findLayer = (project: ImageProject, id: string): Layer | undefined => project.layers.find((l) => l.id === id);

export function vec3(v: Vec3 | number[]): Vec3 {
  return [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0];
}

/** Defaults exposed for tests and presets that need a pristine copy of each section. */
export const SECTION_DEFAULTS = { sampling: defaultSampling, depth: defaultDepth, appearance: defaultAppearance, motion: defaultMotion, formation: defaultFormation, morph: defaultMorph };
