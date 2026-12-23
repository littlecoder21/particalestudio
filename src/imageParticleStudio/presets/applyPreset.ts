/**
 * Applying and capturing presets. A preset describes a complete *look*: it resets the active layer's look sections and the
 * scene settings to defaults and layers the patch on top, so presets never accumulate leftovers from each other. The
 * images, the layer transform, the chosen effect areas and the particle count / resolution / seed of the user's project are
 * never touched unless the preset says so.
 */
import { cloneProject, findLayer, normalizeProject } from "../core/project";
import {
  defaultAppearance, defaultCamera, defaultDeformer, defaultDepth, defaultEmitter, defaultEnvironment, defaultForce, defaultFormation, defaultInteraction, defaultLight,
  defaultMorph, defaultMotion, defaultPhysics, defaultTimeline, newId,
} from "../core/defaults";
import { readParam, resolveParam } from "../core/params";
import type { AnimLayer, ImageProject, Layer, Track } from "../core/types";
import type { Preset, PresetPatch, PresetTrack } from "./presetTypes";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** Recursively copies `patch` into `target` (arrays and scalars replace, objects merge). */
export function mergeInto(target: Obj, patch: Obj): void {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (isObj(v) && isObj(target[k])) mergeInto(target[k] as Obj, v);
    else target[k] = Array.isArray(v) ? v.map((x) => (isObj(x) ? { ...x } : x)) : isObj(v) ? { ...v } : v;
  }
}

/** Resolves a preset track target to a full timeline path for this project, or undefined when it does not exist. */
export function resolveTarget(target: string, layer: Layer, project: ImageProject): string | undefined {
  if (target.startsWith("@")) return target.slice(1);
  const force = /^force\[(\d+)\]\.(.+)$/.exec(target);
  if (force) { const f = project.forces[Number(force[1])]; return f ? `force.${f.id}.${force[2]}` : undefined; }
  const def = /^deformer\[(\d+)\]\.(.+)$/.exec(target);
  if (def) { const d = layer.deformers[Number(def[1])]; return d ? `layer.${layer.id}.deformer.${d.id}.${def[2]}` : undefined; }
  return `layer.${layer.id}.${target}`;
}

export function applyPreset(project: ImageProject, patch: PresetPatch, layerId: string = project.activeLayer): ImageProject {
  const next = cloneProject(project);
  const layer = findLayer(next, layerId) ?? next.layers[0];
  if (patch.mode && patch.mode !== next.mode) { next.mode = patch.mode; next.camera = defaultCamera(patch.mode); }

  if (layer) {
    layer.depth = { ...defaultDepth(), method: layer.depth.method };
    layer.appearance = defaultAppearance();
    layer.motion = defaultMotion();
    layer.formation = defaultFormation();
    layer.morph = { ...defaultMorph(), mapping: layer.morph.mapping };
    layer.deformers = [];
    // The chosen part of the picture is the person's selection, like the layer's position: it survives a change of look.
    layer.emitter = { ...defaultEmitter(), area: { ...layer.emitter.area } };
    if (patch.sampling) mergeInto(layer.sampling as unknown as Obj, patch.sampling as Obj);
    if (patch.depth) mergeInto(layer.depth as unknown as Obj, patch.depth as Obj);
    if (patch.appearance) mergeInto(layer.appearance as unknown as Obj, patch.appearance as Obj);
    if (patch.motion) mergeInto(layer.motion as unknown as Obj, patch.motion as Obj);
    if (patch.formation) mergeInto(layer.formation as unknown as Obj, patch.formation as Obj);
    if (patch.morph) mergeInto(layer.morph as unknown as Obj, patch.morph as Obj);
    if (patch.emitter) mergeInto(layer.emitter as unknown as Obj, patch.emitter as Obj);
    layer.deformers = (patch.deformers ?? []).map((d) => ({ ...defaultDeformer(d.type), ...d, id: newId("df") }));
  }

  const dispersionArea = next.environment.dispersion.area;
  next.environment = defaultEnvironment();
  next.environment.dispersion.area = dispersionArea;
  next.physics = defaultPhysics();
  next.interaction = defaultInteraction();
  next.light = defaultLight();
  next.forces = (patch.forces ?? []).map((f) => ({ ...defaultForce(f.type), ...f, id: newId("fo") }));
  if (patch.environment) mergeInto(next.environment as unknown as Obj, patch.environment as Obj);
  if (patch.physics) mergeInto(next.physics as unknown as Obj, patch.physics as Obj);
  if (patch.interaction) mergeInto(next.interaction as unknown as Obj, patch.interaction as Obj);
  if (patch.light) mergeInto(next.light as unknown as Obj, patch.light as Obj);
  if (patch.camera) mergeInto(next.camera as unknown as Obj, patch.camera as Obj);
  if (patch.background) mergeInto(next.background as unknown as Obj, patch.background as Obj);
  if (patch.render) mergeInto(next.render as unknown as Obj, patch.render as Obj);

  const t = patch.timeline;
  next.timeline = { ...defaultTimeline(), duration: next.timeline.duration, loop: next.timeline.loop, speed: next.timeline.speed, triggers: [], layers: [] };
  if (t && layer) {
    if (t.duration) next.timeline.duration = t.duration;
    if (t.loop) next.timeline.loop = t.loop;
    next.timeline.autoplay = t.autoplay ?? true;
    const tracks: Track[] = [];
    for (const pt of t.tracks) {
      const path = resolveTarget(pt.target, layer, next);
      if (!path || !resolveParam(path)) continue;
      tracks.push({ id: newId("tr"), path, enabled: true, keys: pt.keys.map(([time, v, ease]) => ({ t: time, v, ease: ease ?? "inOutCubic" })) });
    }
    if (tracks.length) {
      const anim: AnimLayer = { id: newId("al"), name: "Preset", enabled: true, weight: 1, blend: "override", delay: 0, speed: 1, loop: t.loop ?? "loop", repeat: 0, reverse: false, duration: next.timeline.duration, tracks };
      next.timeline.layers = [anim];
    }
  }
  return normalizeProject(next);
}

/** Captures the active layer's look and the scene into a reusable patch (user presets). */
export function capturePatch(project: ImageProject, layerId: string = project.activeLayer): PresetPatch {
  const layer = findLayer(project, layerId) ?? project.layers[0];
  const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const patch: PresetPatch = {
    mode: project.mode, environment: copy(project.environment), physics: copy(project.physics), interaction: copy(project.interaction),
    light: copy(project.light), camera: copy(project.camera), background: copy(project.background), render: copy(project.render),
    forces: project.forces.map((f) => { const { id: _id, ...rest } = copy(f); void _id; return rest; }),
  };
  if (layer) {
    const { count: _c, resolution: _r, seed: _s, ...sampling } = copy(layer.sampling);
    void _c; void _r; void _s;
    patch.sampling = sampling;
    patch.depth = copy(layer.depth);
    patch.appearance = copy(layer.appearance);
    patch.motion = copy(layer.motion);
    patch.formation = copy(layer.formation);
    patch.morph = copy(layer.morph);
    patch.emitter = copy(layer.emitter);
    patch.deformers = layer.deformers.map((d) => { const { id: _id, ...rest } = copy(d); void _id; return rest; });
    const tracks: PresetTrack[] = [];
    for (const al of project.timeline.layers) {
      for (const tr of al.tracks) {
        let target: string | undefined;
        if (tr.path.startsWith(`layer.${layer.id}.deformer.`)) {
          const [, , , did, ...rest] = tr.path.split(".");
          const i = layer.deformers.findIndex((d) => d.id === did);
          if (i >= 0) target = `deformer[${i}].${rest.join(".")}`;
        } else if (tr.path.startsWith(`layer.${layer.id}.`)) target = tr.path.slice(`layer.${layer.id}.`.length);
        else if (tr.path.startsWith("force.")) {
          const [, fid, ...rest] = tr.path.split(".");
          const i = project.forces.findIndex((f) => f.id === fid);
          if (i >= 0) target = `force[${i}].${rest.join(".")}`;
        } else if (!tr.path.startsWith("layer.")) target = `@${tr.path}`;
        if (target && readParam(project, tr.path) !== undefined) tracks.push({ target, keys: tr.keys.map((k) => [k.t, k.v, k.ease]) });
      }
    }
    if (tracks.length) patch.timeline = { duration: project.timeline.duration, loop: project.timeline.loop, autoplay: project.timeline.autoplay, tracks };
  }
  return patch;
}

export function customPreset(project: ImageProject, name: string): Preset {
  const colors = project.layers.find((l) => l.id === project.activeLayer)?.appearance.palette ?? ["#7fd6ff", "#2a6fdb"];
  return {
    id: newId("cp"), name: name.trim() || "My preset", category: "Custom", description: "Saved from your project.",
    swatch: [colors[0] ?? "#7fd6ff", colors[colors.length - 1] ?? "#2a6fdb"], patch: capturePatch(project), custom: true,
  };
}
