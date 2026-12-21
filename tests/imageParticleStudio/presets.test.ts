import assert from "node:assert/strict";
import test from "node:test";
import { BUILTIN_PRESETS, PRESET_CATEGORIES } from "../../src/imageParticleStudio/presets/builtin";
import { applyPreset, capturePatch, customPreset } from "../../src/imageParticleStudio/presets/applyPreset";
import { defaultProject, makeLayer } from "../../src/imageParticleStudio/core/defaults";
import { normalizeProject, parseProject, serializeProject } from "../../src/imageParticleStudio/core/project";
import { readParam, resolveParam } from "../../src/imageParticleStudio/core/params";
import type { ImageProject } from "../../src/imageParticleStudio/core/types";

function projectWithLayer(): ImageProject {
  const p = defaultProject("2d");
  p.assets = [{ id: "a1", name: "Test", kind: "image", width: 10, height: 10, dataUrl: "data:image/png;base64,AA==" }];
  const layer = makeLayer("Layer 1", ["a1"]);
  layer.sampling.count = 33_333;
  layer.sampling.resolution = 512;
  layer.sampling.seed = 99;
  layer.transform.x = 0.25;
  p.layers = [layer];
  p.activeLayer = layer.id;
  return p;
}

test("library: at least 35 presets across the six required categories, unique ids and names", () => {
  assert.ok(BUILTIN_PRESETS.length >= 35, `${BUILTIN_PRESETS.length} presets`);
  assert.equal(new Set(BUILTIN_PRESETS.map((p) => p.id)).size, BUILTIN_PRESETS.length);
  assert.equal(new Set(BUILTIN_PRESETS.map((p) => p.name)).size, BUILTIN_PRESETS.length);
  for (const c of ["Image Reconstruction", "Atmospheric", "Formation", "Disintegration", "Deformation", "3D"]) {
    assert.ok(BUILTIN_PRESETS.filter((p) => p.category === c).length >= 5, `category ${c}`);
    assert.ok(PRESET_CATEGORIES.includes(c as never));
  }
});

test("every built-in preset applies cleanly and keeps the user's image, transform and seed", () => {
  for (const preset of BUILTIN_PRESETS) {
    const base = projectWithLayer();
    const out = applyPreset(base, preset.patch);
    const layer = out.layers[0];
    assert.equal(out.layers.length, 1, preset.id);
    assert.deepEqual(layer.assets, ["a1"], preset.id);
    assert.equal(layer.transform.x, 0.25, preset.id);
    assert.equal(layer.sampling.seed, 99, preset.id);
    assert.equal(layer.sampling.resolution, 512, preset.id);
    if (preset.patch.sampling?.count === undefined) assert.equal(layer.sampling.count, 33_333, `${preset.id} must not change the count`);
    assert.equal(out.assets.length, 1);
    // The result is a valid project: it survives a save/load round trip unchanged.
    assert.deepEqual(parseProject(serializeProject(out)), out, preset.id);
    if (preset.patch.mode) assert.equal(out.mode, preset.patch.mode, preset.id);
  }
});

test("preset animation tracks all resolve to real parameters and read their current value", () => {
  let tracks = 0;
  for (const preset of BUILTIN_PRESETS) {
    if (!preset.patch.timeline) continue;
    const out = applyPreset(projectWithLayer(), preset.patch);
    const declared = preset.patch.timeline.tracks.length;
    const got = out.timeline.layers.flatMap((l) => l.tracks);
    assert.equal(got.length, declared, `${preset.id}: ${declared} tracks declared, ${got.length} survived normalisation`);
    for (const t of got) {
      assert.ok(resolveParam(t.path), `${preset.id}: ${t.path}`);
      assert.ok(readParam(out, t.path) !== undefined, `${preset.id}: ${t.path} unreadable`);
      assert.ok(t.keys.length >= 2 && t.keys.every((k, i) => i === 0 || k.t >= t.keys[i - 1].t), `${preset.id}: keys ordered`);
    }
    tracks += got.length;
    assert.equal(out.timeline.autoplay, true, preset.id);
  }
  assert.ok(tracks >= 13, `${tracks} animated presets`);
});

test("applying a preset resets the previous look instead of stacking on it", () => {
  const forces = BUILTIN_PRESETS.find((p) => p.id === "wind-away")!;
  const calm = BUILTIN_PRESETS.find((p) => p.id === "fine-grain-photo")!;
  const a = applyPreset(projectWithLayer(), forces.patch);
  assert.ok(a.forces.length > 0 && a.timeline.layers.length === 1);
  const b = applyPreset(a, calm.patch);
  assert.equal(b.forces.length, 0, "forces cleared");
  assert.equal(b.timeline.layers.length, 0, "old animation cleared");
  assert.equal(b.layers[0].deformers.length, 0);
});

test("3D presets switch the project to 3D with a perspective camera; 2D presets stay 2D", () => {
  const three = applyPreset(projectWithLayer(), BUILTIN_PRESETS.find((p) => p.id === "relief-depth")!.patch);
  assert.equal(three.mode, "3d");
  assert.equal(three.camera.projection, "perspective");
  assert.equal(three.layers[0].depth.method, "brightness");
  const two = applyPreset(three, BUILTIN_PRESETS.find((p) => p.id === "liquid-waves")!.patch);
  assert.equal(two.mode, "3d", "a look preset does not silently change the mode");
});

test("deformation presets create deformers with fresh ids; force presets create forces", () => {
  const a = applyPreset(projectWithLayer(), BUILTIN_PRESETS.find((p) => p.id === "liquid-waves")!.patch);
  const b = applyPreset(projectWithLayer(), BUILTIN_PRESETS.find((p) => p.id === "liquid-waves")!.patch);
  assert.equal(a.layers[0].deformers.length, 2);
  assert.notEqual(a.layers[0].deformers[0].id, b.layers[0].deformers[0].id);
  const wind = applyPreset(projectWithLayer(), BUILTIN_PRESETS.find((p) => p.id === "wind-away")!.patch);
  assert.equal(wind.forces[0].type, "wind");
});

test("custom presets: capture a look, apply it to another project and get the same look back", () => {
  const original = applyPreset(projectWithLayer(), BUILTIN_PRESETS.find((p) => p.id === "wind-away")!.patch);
  original.layers[0].appearance.size = 2.4;
  original.environment.bloom = 1.1;
  original.layers[0].deformers = [];
  const saved = customPreset(original, "  My look  ");
  assert.equal(saved.name, "My look");
  assert.equal(saved.category, "Custom");
  const target = projectWithLayer();
  const restored = applyPreset(target, saved.patch);
  assert.equal(restored.layers[0].appearance.size, 2.4);
  assert.equal(restored.environment.bloom, 1.1);
  assert.equal(restored.forces.length, original.forces.length);
  assert.equal(restored.forces[0].type, "wind");
  assert.equal(restored.layers[0].sampling.count, 33_333, "captured presets do not carry the particle count");
  assert.equal(restored.timeline.layers[0]?.tracks.length, original.timeline.layers[0].tracks.length);
  // Captured timelines point at the new project's ids, not the old ones.
  for (const t of restored.timeline.layers[0].tracks) assert.ok(readParam(restored, t.path) !== undefined, t.path);
  assert.deepEqual(capturePatch(restored).appearance, capturePatch(original).appearance);
});

test("normalizeProject repairs hostile input without throwing", () => {
  const p = normalizeProject({ version: 1, layers: [{ id: "x", appearance: { size: 1e9, shape: "nope", palette: ["red", 4] } }], forces: [{ type: "zzz" }] });
  assert.ok(p.layers[0].appearance.size <= 8);
  assert.equal(p.layers[0].appearance.shape, "dust");
  assert.ok(p.layers[0].appearance.palette.every((c) => /^#[0-9a-f]{6}$/i.test(c)));
});
