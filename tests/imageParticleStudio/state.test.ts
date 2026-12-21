import assert from "node:assert/strict";
import test from "node:test";
import { defaultProject } from "../../src/imageParticleStudio/core/defaults";
import { readParam } from "../../src/imageParticleStudio/core/params";
import { normalizeProject } from "../../src/imageParticleStudio/core/project";
import type { ImageAsset, ImageProject } from "../../src/imageParticleStudio/core/types";
import {
  addAnimLayer, addAssetToLayer, addDeformer, addForce, addKey, addLayerWithAsset, addTrack, addTrigger, deleteKey, deleteLayer, dropDeadTracks,
  duplicateLayer, exportAnimation, importAnimation, moveAssetInLayer, moveDeformer, moveLayer, removeAnimLayer, removeAssetFromLayer, removeDeformer, removeForce,
  removeTrack, replaceAsset, setDepthMap, setParamByPath, setStudioMode, updateKey,
} from "../../src/imageParticleStudio/state/operations";
import {
  addCustomPreset, AutoSaver, DEFAULT_PREFS, loadCustomPresets, loadPrefs, loadSavedProject, MemoryKV, PROJECT_KEY, saveCustomPresets, savePrefs, saveProject,
} from "../../src/imageParticleStudio/state/persistence";
import { getIn, ProjectStore, setIn } from "../../src/imageParticleStudio/state/ProjectStore";

let n = 0;
const asset = (name = "img"): ImageAsset => ({ id: `as${++n}`, name, kind: "image", width: 8, height: 8, dataUrl: "data:image/png;base64,AA==" });

function withLayer(): ImageProject {
  return addLayerWithAsset(defaultProject("2d"), asset("first"));
}

/* ───────────────────────────── setIn / getIn ───────────────────────────── */

test("setIn copies only the path and shares everything else", () => {
  const big = { huge: "x".repeat(1000), a: { b: [{ c: 1 }, { c: 2 }], other: { keep: true } } };
  const next = setIn(big, "a.b.1.c", 9);
  assert.equal(getIn(next, "a.b.1.c"), 9);
  assert.equal(getIn(big, "a.b.1.c"), 2, "input is untouched");
  assert.equal(next.huge, big.huge);
  assert.equal(next.a.other, big.a.other, "sibling subtree is shared, not copied");
  assert.equal(next.a.b[0], big.a.b[0]);
  assert.notEqual(next.a.b, big.a.b);
});

test("setIn ignores paths that do not exist and returns the same object for no-op writes", () => {
  const o = { a: { b: 1 } };
  assert.equal(setIn(o, "a.zzz.q", 1), o);
  assert.equal(setIn(o, "a.b", 1), o);
  assert.equal(setIn({ list: [1, 2] }, "list.5", 1).list.length, 2);
});

/* ───────────────────────────── ProjectStore ───────────────────────────── */

test("store: undo and redo walk the history and notify subscribers", () => {
  const store = new ProjectStore(withLayer());
  const seen: number[] = [];
  store.subscribe(() => seen.push(store.revision));
  const id = store.project.layers[0].id;
  store.setLayerValue(id, "appearance.size", 2, "a");
  store.breakCoalescing();
  store.setLayerValue(id, "appearance.size", 3, "b");
  assert.equal(store.project.layers[0].appearance.size, 3);
  assert.ok(store.undo());
  assert.equal(store.project.layers[0].appearance.size, 2);
  assert.ok(store.undo());
  assert.notEqual(store.project.layers[0].appearance.size, 2);
  assert.equal(store.undo(), false);
  assert.ok(store.redo());
  assert.equal(store.project.layers[0].appearance.size, 2);
  assert.equal(seen.length, 5, "two edits, two undos, one redo; the failed undo does not notify");
});

test("store: a drag (same key, short interval) is a single undo step", () => {
  let t = 1000;
  const store = new ProjectStore(withLayer(), { now: () => t, coalesceMs: 700 });
  const id = store.project.layers[0].id;
  const original = store.project.layers[0].appearance.size;
  for (let i = 1; i <= 25; i++) { t += 16; store.setLayerValue(id, "appearance.size", i / 10); }
  assert.equal(store.undoDepth, 1);
  store.undo();
  assert.equal(store.project.layers[0].appearance.size, original);
  // after a pause the same key starts a new step
  store.redo();
  t += 5000;
  store.setLayerValue(id, "appearance.size", 7);
  assert.equal(store.undoDepth, 2);
});

test("store: a new edit clears the redo stack, history:false edits are not undoable, limit is enforced", () => {
  const store = new ProjectStore(withLayer(), { limit: 5 });
  const id = store.project.layers[0].id;
  for (let i = 0; i < 12; i++) { store.updateLayer(id, (l) => ({ ...l, name: `n${i}` })); }
  assert.equal(store.undoDepth, 5);
  store.undo();
  assert.ok(store.canRedo);
  store.updateLayer(id, (l) => ({ ...l, name: "fresh" }));
  assert.equal(store.canRedo, false);
  const depth = store.undoDepth;
  store.update((p) => ({ ...p, name: "silent" }), { history: false });
  assert.equal(store.undoDepth, depth);
  assert.equal(store.project.name, "silent");
});

test("store: reset forgets history; identical writes do not notify", () => {
  const store = new ProjectStore(withLayer());
  let calls = 0;
  store.subscribe(() => calls++);
  store.set(store.project);
  assert.equal(calls, 0);
  store.setValue("name", "x");
  store.reset(defaultProject("3d"));
  assert.equal(store.canUndo, false);
  assert.equal(store.project.mode, "3d");
});

/* ───────────────────────────── layer / asset operations ───────────────────────────── */

test("layers: add, duplicate, move, delete keep assets and the active layer consistent", () => {
  let p = withLayer();
  const first = p.layers[0].id;
  p = addLayerWithAsset(p, asset("second"));
  const second = p.layers[1].id;
  assert.equal(p.activeLayer, second);
  p = duplicateLayer(p, first);
  assert.equal(p.layers.length, 3);
  const copy = p.layers[1];
  assert.notEqual(copy.id, first);
  assert.equal(p.activeLayer, copy.id);
  assert.deepEqual(copy.assets, p.layers[0].assets, "a copy shares the same image");
  p = moveLayer(p, copy.id, 1);
  assert.equal(p.layers[2].id, copy.id);
  p = moveLayer(p, copy.id, 1);
  assert.equal(p.layers[2].id, copy.id, "cannot move past the top");
  p = deleteLayer(p, first);
  assert.equal(p.layers.some((l) => l.id === first), false);
  assert.ok(p.layers.some((l) => l.id === p.activeLayer));
  assert.ok(p.assets.some((a) => p.layers[0].assets.includes(a.id)));
  // deleting a layer drops the asset nobody uses any more
  const lone = addLayerWithAsset(defaultProject("2d"), asset("lone"));
  assert.equal(deleteLayer(lone, lone.layers[0].id).assets.length, 0);
});

test("morph chain: add, reorder, replace and remove images; depth map attach/detach", () => {
  let p = withLayer();
  const id = p.layers[0].id;
  p = addAssetToLayer(p, id, asset("b"));
  p = addAssetToLayer(p, id, asset("c"));
  assert.equal(p.layers[0].assets.length, 3);
  const [a0, a1] = p.layers[0].assets;
  p = moveAssetInLayer(p, id, 0, 1);
  assert.deepEqual(p.layers[0].assets.slice(0, 2), [a1, a0]);
  p = replaceAsset(p, id, 2, asset("d"));
  assert.equal(p.layers[0].assets.length, 3);
  assert.equal(p.assets.length, 3, "the replaced image is pruned");
  p = setIn(p, "layers.0.morph.position", 2);
  p = removeAssetFromLayer(p, id, 2);
  assert.ok(p.layers[0].morph.position <= 1, "morph position is clamped to the shorter chain");
  assert.equal(removeAssetFromLayer(removeAssetFromLayer(p, id, 1), id, 0).layers[0].assets.length, 1, "the last image cannot be removed");
  p = setDepthMap(p, p.layers[0].assets[0], "data:image/png;base64,BB==");
  assert.ok(p.assets.find((a) => a.id === p.layers[0].assets[0])?.depthUrl);
  p = setDepthMap(p, p.layers[0].assets[0], "");
  assert.equal(p.assets.find((a) => a.id === p.layers[0].assets[0])?.depthUrl, undefined);
});

test("switching 2D/3D resets the camera to that mode's default and keeps the layers", () => {
  const p = withLayer();
  const p3 = setStudioMode(p, "3d");
  assert.equal(p3.mode, "3d");
  assert.equal(p3.layers, p.layers);
  assert.equal(setStudioMode(p3, "3d"), p3);
  assert.notDeepEqual(p3.camera, p.camera);
});

test("deformers and forces: add, reorder, remove, and tracks that pointed at them disappear", () => {
  let p = withLayer();
  const lid = p.layers[0].id;
  p = addDeformer(p, lid, "twist");
  p = addDeformer(p, lid, "waveH");
  const [d1, d2] = p.layers[0].deformers;
  p = moveDeformer(p, lid, d2.id, -1);
  assert.equal(p.layers[0].deformers[0].id, d2.id);
  p = addAnimLayer(p);
  const anim = p.timeline.layers[0].id;
  p = addTrack(p, anim, `layer.${lid}.deformer.${d1.id}.strength`);
  assert.equal(p.timeline.layers[0].tracks.length, 1);
  p = removeDeformer(p, lid, d1.id);
  assert.equal(p.timeline.layers[0].tracks.length, 0, "track of the removed deformer is dropped");

  p = addForce(p, "wind");
  const fid = p.forces[0].id;
  p = addTrack(p, anim, `force.${fid}.strength`);
  assert.equal(p.timeline.layers[0].tracks.length, 1);
  p = removeForce(p, fid);
  assert.equal(p.forces.length, 0);
  assert.equal(p.timeline.layers[0].tracks.length, 0);
  assert.equal(dropDeadTracks(p), p, "nothing to drop is a no-op");
});

/* ───────────────────────────── animation operations ───────────────────────────── */

test("tracks and keys: add, sort, merge near-duplicates, edit, delete", () => {
  let p = withLayer();
  const lid = p.layers[0].id;
  p = addAnimLayer(p, "Reveal");
  const anim = p.timeline.layers[0].id;
  const path = `layer.${lid}.formation.progress`;
  p = addTrack(p, anim, path, 0);
  p = addTrack(p, anim, path, 1);
  assert.equal(p.timeline.layers[0].tracks.length, 1, "a parameter has one track per animation layer");
  assert.equal(addTrack(p, anim, "layer.nope.formation.progress"), p, "unknown targets are refused");
  assert.equal(addTrack(p, anim, `layer.${lid}.sampling.seed`), p, "non-animatable parameters are refused");
  const tid = p.timeline.layers[0].tracks[0].id;
  p = addKey(p, anim, tid, 3, 1);
  p = addKey(p, anim, tid, 1.5, 0.4);
  assert.deepEqual(p.timeline.layers[0].tracks[0].keys.map((k) => k.t), [0, 1.5, 3]);
  p = addKey(p, anim, tid, 1.501, 0.9);
  assert.equal(p.timeline.layers[0].tracks[0].keys.length, 3, "a key within 1/120 s is updated, not duplicated");
  assert.equal(p.timeline.layers[0].tracks[0].keys[1].v, 0.9);
  p = updateKey(p, anim, tid, 1, { t: 5 });
  assert.deepEqual(p.timeline.layers[0].tracks[0].keys.map((k) => k.t), [0, 3, 5], "moving a key past another re-sorts");
  p = updateKey(p, anim, tid, 0, { ease: "outBack" });
  assert.equal(p.timeline.layers[0].tracks[0].keys[0].ease, "outBack");
  p = deleteKey(p, anim, tid, 2);
  assert.equal(p.timeline.layers[0].tracks[0].keys.length, 2);
  p = removeTrack(p, anim, tid);
  assert.equal(p.timeline.layers[0].tracks.length, 0);
  p = removeAnimLayer(addTrigger(p, { event: "pointerdown", action: "playLayer", layerId: anim }), anim);
  assert.equal(p.timeline.triggers.length, 0, "triggers pointing at a deleted animation layer are removed");
});

test("setParamByPath writes layer, deformer, force and global parameters", () => {
  let p = withLayer();
  const lid = p.layers[0].id;
  p = addDeformer(p, lid, "twist");
  p = addForce(p, "wind");
  const did = p.layers[0].deformers[0].id, fid = p.forces[0].id;
  p = setParamByPath(p, `layer.${lid}.formation.progress`, 0.25);
  p = setParamByPath(p, `layer.${lid}.deformer.${did}.strength`, 0.77);
  p = setParamByPath(p, `force.${fid}.strength`, 3.5);
  p = setParamByPath(p, "camera.yaw", 1.2);
  assert.equal(readParam(p, `layer.${lid}.formation.progress`), 0.25);
  assert.equal(readParam(p, `layer.${lid}.deformer.${did}.strength`), 0.77);
  assert.equal(readParam(p, `force.${fid}.strength`), 3.5);
  assert.equal(p.camera.yaw, 1.2);
  assert.equal(setParamByPath(p, "layer.missing.formation.progress", 1), p);
});

test("animation export/import round-trips and skips tracks without a target", () => {
  let p = withLayer();
  const lid = p.layers[0].id;
  p = addAnimLayer(p, "Orbit");
  const anim = p.timeline.layers[0].id;
  p = addTrack(p, anim, `layer.${lid}.formation.progress`, 0);
  p = addTrack(p, anim, "camera.yaw", 0);
  const json = exportAnimation(p);
  const same = importAnimation(p, json);
  assert.equal(same.skipped, 0);
  assert.equal(same.project.timeline.layers[0].tracks.length, 2);
  // into a project with a different layer: the layer track is skipped, the camera track survives
  const other = withLayer();
  const imported = importAnimation(other, json);
  assert.equal(imported.skipped, 1);
  assert.equal(imported.project.timeline.layers[0].tracks.length, 1);
  assert.throws(() => importAnimation(p, "not json"), /valid JSON/);
  assert.throws(() => importAnimation(p, JSON.stringify({ kind: "something-else" })), /not an Image Particle Studio animation/);
});

/* ───────────────────────────── persistence ───────────────────────────── */

test("project save/load through a key-value store keeps the project and survives damage", async () => {
  const kv = new MemoryKV();
  assert.equal(await loadSavedProject(kv), null);
  const p = addLayerWithAsset(defaultProject("3d"), asset("keep"));
  await saveProject(kv, p);
  const back = await loadSavedProject(kv);
  assert.ok(back);
  assert.equal(back.layers.length, 1);
  assert.equal(back.assets[0].name, "keep");
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(back))), back);
  await kv.set(PROJECT_KEY, "{broken");
  assert.equal(await loadSavedProject(kv), null, "damaged saves are ignored, not thrown");
  await kv.set(PROJECT_KEY, JSON.stringify({ layers: "nope", forces: 7 }));
  const hostile = await loadSavedProject(kv);
  assert.ok(hostile && Array.isArray(hostile.layers), "hostile content is normalised");
});

test("AutoSaver debounces: many schedules write only the latest project once", async () => {
  const kv = new MemoryKV();
  let writes = 0;
  const original = kv.set.bind(kv);
  kv.set = async (k, v) => { writes++; await original(k, v); };
  const saver = new AutoSaver(kv, 20);
  for (let i = 0; i < 10; i++) saver.schedule({ ...defaultProject("2d"), name: `v${i}` });
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(writes, 1);
  assert.equal((await loadSavedProject(kv))?.name, "v9");
  saver.schedule({ ...defaultProject("2d"), name: "flushed" });
  await saver.flush();
  assert.equal((await loadSavedProject(kv))?.name, "flushed");
  saver.dispose();
});

test("custom presets and prefs persist through a Storage-like object and tolerate garbage", () => {
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.deepEqual(loadCustomPresets(storage), []);
  const p = withLayer();
  const list = addCustomPreset([], p, "  My look  ");
  assert.equal(list[0].name, "My look");
  assert.equal(list[0].category, "Custom");
  assert.ok(saveCustomPresets(storage, list));
  const back = loadCustomPresets(storage);
  assert.equal(back.length, 1);
  assert.equal(back[0].id, list[0].id);
  assert.equal(back[0].custom, true);
  mem.set("image-studio-custom-presets", JSON.stringify([{ id: 1 }, null, "x", { id: "ok", name: "Ok", patch: {} }]));
  assert.equal(loadCustomPresets(storage).length, 1);
  mem.set("image-studio-custom-presets", "{{");
  assert.deepEqual(loadCustomPresets(storage), []);
  assert.deepEqual(loadCustomPresets(null), []);
  assert.equal(saveCustomPresets(null, list), false);

  assert.deepEqual(loadPrefs(storage), DEFAULT_PREFS);
  savePrefs(storage, { ...DEFAULT_PREFS, tab: "physics", tool: "camera", showHud: false });
  const prefs = loadPrefs(storage);
  assert.equal(prefs.tab, "physics");
  assert.equal(prefs.tool, "camera");
  assert.equal(prefs.showHud, false);
  mem.set("image-studio-prefs", JSON.stringify({ tab: 3, tool: "nonsense" }));
  assert.equal(loadPrefs(storage).tool, "interact");
});
