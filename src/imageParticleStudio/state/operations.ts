/**
 * Pure project edits used by the UI (and covered by Node tests): layers, assets, deformers, forces and the animation
 * timeline. Every function returns a new project and leaves its input untouched.
 */
import { defaultDeformer, defaultForce, makeLayer, newId } from "../core/defaults";
import { readParam, resolveParam } from "../core/params";
import { normalizeProject } from "../core/project";
import { setIn } from "./ProjectStore";
import type {
  AnimLayer, DeformerType, ForceType, ImageAsset, ImageProject, Keyframe, Layer, StudioMode, Track, Trigger,
} from "../core/types";
import { defaultCamera } from "../core/defaults";
import type { EasingName } from "../animation/easing";

const MAX_LAYERS = 24;
const MAX_DEFORMERS = 16;
const MAX_FORCES = 12;

const withLayers = (p: ImageProject, layers: Layer[], activeLayer = p.activeLayer): ImageProject => ({ ...p, layers, activeLayer });

/* ───────────────────────────── layers & assets ───────────────────────────── */

export function addLayerWithAsset(p: ImageProject, asset: ImageAsset): ImageProject {
  if (p.layers.length >= MAX_LAYERS) return p;
  const layer = makeLayer(asset.name || "Layer", [asset.id]);
  return { ...p, assets: [...p.assets, asset], layers: [...p.layers, layer], activeLayer: layer.id };
}

/** Appends an asset to a layer's morph chain (image → image / shape / text). */
export function addAssetToLayer(p: ImageProject, layerId: string, asset: ImageAsset): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer || layer.assets.length >= 32) return p;
  const layers = p.layers.map((l) => (l.id === layerId ? { ...l, assets: [...l.assets, asset.id] } : l));
  return { ...p, assets: [...p.assets, asset], layers };
}

/** Replaces one asset of a layer (the first by default) with another image. */
export function replaceAsset(p: ImageProject, layerId: string, index: number, asset: ImageAsset): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer || index < 0 || index >= layer.assets.length) return p;
  const assets = [...layer.assets];
  assets[index] = asset.id;
  const next = withLayers(p, p.layers.map((l) => (l.id === layerId ? { ...l, assets } : l)));
  return pruneAssets({ ...next, assets: [...next.assets, asset] });
}

export function removeAssetFromLayer(p: ImageProject, layerId: string, index: number): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer || layer.assets.length <= 1 || index < 0 || index >= layer.assets.length) return p;
  const assets = layer.assets.filter((_, i) => i !== index);
  const maxPos = Math.max(0, assets.length - 1);
  const next = p.layers.map((l) => (l.id === layerId ? { ...l, assets, morph: { ...l.morph, position: Math.min(l.morph.position, maxPos) } } : l));
  return pruneAssets(withLayers(p, next));
}

export function moveAssetInLayer(p: ImageProject, layerId: string, index: number, dir: -1 | 1): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  const to = index + dir;
  if (!layer || index < 0 || to < 0 || index >= layer.assets.length || to >= layer.assets.length) return p;
  const assets = [...layer.assets];
  [assets[index], assets[to]] = [assets[to], assets[index]];
  return withLayers(p, p.layers.map((l) => (l.id === layerId ? { ...l, assets } : l)));
}

/** Attaches (or removes, with "") a grayscale depth map to an asset. */
export function setDepthMap(p: ImageProject, assetId: string, depthUrl: string): ImageProject {
  const assets = p.assets.map((a) => {
    if (a.id !== assetId) return a;
    const copy = { ...a };
    if (depthUrl) copy.depthUrl = depthUrl; else delete copy.depthUrl;
    return copy;
  });
  return { ...p, assets };
}

/** Drops assets no layer uses any more. */
export function pruneAssets(p: ImageProject): ImageProject {
  const used = new Set(p.layers.flatMap((l) => l.assets));
  const assets = p.assets.filter((a) => used.has(a.id));
  return assets.length === p.assets.length ? p : { ...p, assets };
}

export function duplicateLayer(p: ImageProject, id: string): ImageProject {
  const index = p.layers.findIndex((l) => l.id === id);
  if (index < 0 || p.layers.length >= MAX_LAYERS) return p;
  const src = p.layers[index];
  const copy: Layer = JSON.parse(JSON.stringify(src));
  copy.id = newId("ly");
  copy.name = `${src.name} copy`;
  copy.deformers = copy.deformers.map((d) => ({ ...d, id: newId("df") }));
  copy.transform = { ...copy.transform, x: copy.transform.x + 0.12, y: copy.transform.y - 0.12 };
  const layers = [...p.layers.slice(0, index + 1), copy, ...p.layers.slice(index + 1)];
  return withLayers(p, layers, copy.id);
}

/** Removes a layer together with the animation tracks that pointed at it and any assets nothing else uses. */
export function deleteLayer(p: ImageProject, id: string): ImageProject {
  if (!p.layers.some((l) => l.id === id)) return p;
  const layers = p.layers.filter((l) => l.id !== id);
  const active = p.activeLayer === id ? (layers[Math.max(0, p.layers.findIndex((l) => l.id === id) - 1)]?.id ?? "") : p.activeLayer;
  return dropDeadTracks(pruneAssets(withLayers(p, layers, active)));
}

export function moveLayer(p: ImageProject, id: string, dir: -1 | 1): ImageProject {
  const i = p.layers.findIndex((l) => l.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= p.layers.length) return p;
  const layers = p.layers.slice();
  [layers[i], layers[j]] = [layers[j], layers[i]];
  return withLayers(p, layers);
}

/** Switching 2D ↔ 3D resets the camera to that mode's default; everything else is kept. */
export function setStudioMode(p: ImageProject, mode: StudioMode): ImageProject {
  if (p.mode === mode) return p;
  return { ...p, mode, camera: defaultCamera(mode) };
}

/* ───────────────────────────── deformers & forces ───────────────────────────── */

export function addDeformer(p: ImageProject, layerId: string, type: DeformerType): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer || layer.deformers.length >= MAX_DEFORMERS) return p;
  return withLayers(p, p.layers.map((l) => (l.id === layerId ? { ...l, deformers: [...l.deformers, defaultDeformer(type)] } : l)));
}

export function removeDeformer(p: ImageProject, layerId: string, deformerId: string): ImageProject {
  const next = withLayers(p, p.layers.map((l) => (l.id === layerId ? { ...l, deformers: l.deformers.filter((d) => d.id !== deformerId) } : l)));
  return dropDeadTracks(next);
}

export function moveDeformer(p: ImageProject, layerId: string, deformerId: string, dir: -1 | 1): ImageProject {
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer) return p;
  const i = layer.deformers.findIndex((d) => d.id === deformerId), j = i + dir;
  if (i < 0 || j < 0 || j >= layer.deformers.length) return p;
  const deformers = layer.deformers.slice();
  [deformers[i], deformers[j]] = [deformers[j], deformers[i]];
  return withLayers(p, p.layers.map((l) => (l.id === layerId ? { ...l, deformers } : l)));
}

export function addForce(p: ImageProject, type: ForceType): ImageProject {
  if (p.forces.length >= MAX_FORCES) return p;
  return { ...p, forces: [...p.forces, defaultForce(type)] };
}

export function removeForce(p: ImageProject, id: string): ImageProject {
  return dropDeadTracks({ ...p, forces: p.forces.filter((f) => f.id !== id) });
}

/* ───────────────────────────── animation ───────────────────────────── */

const mapAnim = (p: ImageProject, fn: (layers: AnimLayer[]) => AnimLayer[]): ImageProject => ({ ...p, timeline: { ...p.timeline, layers: fn(p.timeline.layers) } });
const mapAnimLayer = (p: ImageProject, id: string, fn: (l: AnimLayer) => AnimLayer): ImageProject => mapAnim(p, (ls) => ls.map((l) => (l.id === id ? fn(l) : l)));

/** Removes tracks whose target no longer exists (deleted layer / deformer / force) and triggers pointing at deleted animation layers. */
export function dropDeadTracks(p: ImageProject): ImageProject {
  let changed = false;
  const layers = p.timeline.layers.map((al) => {
    const tracks = al.tracks.filter((t) => readParam(p, t.path) !== undefined);
    if (tracks.length === al.tracks.length) return al;
    changed = true;
    return { ...al, tracks };
  });
  return changed ? { ...p, timeline: { ...p.timeline, layers } } : p;
}

export function makeAnimLayer(name: string, duration: number): AnimLayer {
  return { id: newId("al"), name, enabled: true, weight: 1, blend: "override", delay: 0, speed: 1, loop: "loop", repeat: 0, reverse: false, duration, tracks: [] };
}

export function addAnimLayer(p: ImageProject, name = `Animation ${p.timeline.layers.length + 1}`): ImageProject {
  if (p.timeline.layers.length >= 32) return p;
  return mapAnim(p, (ls) => [...ls, makeAnimLayer(name, p.timeline.duration)]);
}

export function removeAnimLayer(p: ImageProject, id: string): ImageProject {
  const next = mapAnim(p, (ls) => ls.filter((l) => l.id !== id));
  return { ...next, timeline: { ...next.timeline, triggers: next.timeline.triggers.filter((t) => t.layerId !== id) } };
}

export function updateAnimLayer(p: ImageProject, id: string, patch: Partial<Omit<AnimLayer, "id" | "tracks">>): ImageProject {
  return mapAnimLayer(p, id, (l) => ({ ...l, ...patch }));
}

/** Adds a track for `path` seeded with a key at `time` holding the parameter's current value. */
export function addTrack(p: ImageProject, animId: string, path: string, time = 0): ImageProject {
  const value = readParam(p, path);
  if (value === undefined || !resolveParam(path)) return p;
  const al = p.timeline.layers.find((l) => l.id === animId);
  if (!al || al.tracks.length >= 128 || al.tracks.some((t) => t.path === path)) return p;
  const track: Track = { id: newId("tk"), path, enabled: true, keys: [{ t: Math.max(0, time), v: value, ease: "inOutCubic" }] };
  return mapAnimLayer(p, animId, (l) => ({ ...l, tracks: [...l.tracks, track] }));
}

export function removeTrack(p: ImageProject, animId: string, trackId: string): ImageProject {
  return mapAnimLayer(p, animId, (l) => ({ ...l, tracks: l.tracks.filter((t) => t.id !== trackId) }));
}

export function setTrackEnabled(p: ImageProject, animId: string, trackId: string, enabled: boolean): ImageProject {
  return mapTrack(p, animId, trackId, (t) => ({ ...t, enabled }));
}

const mapTrack = (p: ImageProject, animId: string, trackId: string, fn: (t: Track) => Track): ImageProject =>
  mapAnimLayer(p, animId, (l) => ({ ...l, tracks: l.tracks.map((t) => (t.id === trackId ? fn(t) : t)) }));

const sortKeys = (keys: Keyframe[]): Keyframe[] => keys.slice().sort((a, b) => a.t - b.t);

/** Adds a keyframe (or updates the one already at that time, within 1/120 s). */
export function addKey(p: ImageProject, animId: string, trackId: string, t: number, v: number, ease: EasingName = "inOutCubic"): ImageProject {
  return mapTrack(p, animId, trackId, (tr) => {
    if (tr.keys.length >= 512) return tr;
    const at = Math.max(0, t);
    const hit = tr.keys.findIndex((k) => Math.abs(k.t - at) < 1 / 120);
    if (hit >= 0) return { ...tr, keys: tr.keys.map((k, i) => (i === hit ? { ...k, v } : k)) };
    return { ...tr, keys: sortKeys([...tr.keys, { t: at, v, ease }]) };
  });
}

export function updateKey(p: ImageProject, animId: string, trackId: string, index: number, patch: Partial<Keyframe>): ImageProject {
  return mapTrack(p, animId, trackId, (tr) => {
    if (index < 0 || index >= tr.keys.length) return tr;
    const keys = tr.keys.map((k, i) => (i === index ? { ...k, ...patch, t: Math.max(0, patch.t ?? k.t) } : k));
    return { ...tr, keys: sortKeys(keys) };
  });
}

export function deleteKey(p: ImageProject, animId: string, trackId: string, index: number): ImageProject {
  return mapTrack(p, animId, trackId, (tr) => (index < 0 || index >= tr.keys.length ? tr : { ...tr, keys: tr.keys.filter((_, i) => i !== index) }));
}

export function addTrigger(p: ImageProject, trigger: Omit<Trigger, "id">): ImageProject {
  if (p.timeline.triggers.length >= 32) return p;
  return { ...p, timeline: { ...p.timeline, triggers: [...p.timeline.triggers, { ...trigger, id: newId("tg") }] } };
}

export function removeTrigger(p: ImageProject, id: string): ImageProject {
  return { ...p, timeline: { ...p.timeline, triggers: p.timeline.triggers.filter((t) => t.id !== id) } };
}

export function updateTrigger(p: ImageProject, id: string, patch: Partial<Omit<Trigger, "id">>): ImageProject {
  return { ...p, timeline: { ...p.timeline, triggers: p.timeline.triggers.map((t) => (t.id === id ? { ...t, ...patch } : t)) } };
}

/** Animation-only export: the timeline as a standalone JSON document that can be imported into another project. */
export function exportAnimation(p: ImageProject): string {
  return JSON.stringify({ kind: "image-particle-studio-animation", version: 1, timeline: p.timeline }, null, 2);
}

/** Imports an animation document; tracks whose targets do not exist in this project are dropped. Returns the project and how many tracks were skipped. */
export function importAnimation(p: ImageProject, json: string): { project: ImageProject; skipped: number } {
  let data: unknown;
  try { data = JSON.parse(json); } catch { throw new Error("That file is not valid JSON."); }
  const doc = data as { kind?: unknown; timeline?: unknown } | null;
  if (!doc || doc.kind !== "image-particle-studio-animation" || typeof doc.timeline !== "object" || doc.timeline === null) throw new Error("That is not an Image Particle Studio animation file.");
  const incoming = (doc.timeline as { layers?: { tracks?: unknown[] }[] }).layers ?? [];
  const declared = incoming.reduce((n, l) => n + (Array.isArray(l.tracks) ? l.tracks.length : 0), 0);
  // Re-normalise against this project so only tracks whose targets exist survive.
  const merged = normalizeProject({ ...p, timeline: doc.timeline });
  const kept = merged.timeline.layers.reduce((n, l) => n + l.tracks.length, 0);
  return { project: { ...p, timeline: merged.timeline }, skipped: Math.max(0, declared - kept) };
}

/** Writes a numeric value by timeline path ("layer.<id>.formation.progress", "force.<id>.strength", "camera.yaw") into a project. */
export function setParamByPath(p: ImageProject, path: string, value: number): ImageProject {
  if (path.startsWith("layer.")) {
    const rest = path.slice(6), dot = rest.indexOf(".");
    if (dot < 0) return p;
    const li = p.layers.findIndex((l) => l.id === rest.slice(0, dot));
    if (li < 0) return p;
    const tail = rest.slice(dot + 1);
    if (tail.startsWith("deformer.")) {
      const parts = tail.slice(9).split(".");
      const di = p.layers[li].deformers.findIndex((d) => d.id === parts[0]);
      return di < 0 ? p : setIn(p, `layers.${li}.deformers.${di}.${parts.slice(1).join(".")}`, value);
    }
    return setIn(p, `layers.${li}.${tail}`, value);
  }
  if (path.startsWith("force.")) {
    const rest = path.slice(6), dot = rest.indexOf(".");
    if (dot < 0) return p;
    const fi = p.forces.findIndex((f) => f.id === rest.slice(0, dot));
    return fi < 0 ? p : setIn(p, `forces.${fi}.${rest.slice(dot + 1)}`, value);
  }
  return setIn(p, path, value);
}
