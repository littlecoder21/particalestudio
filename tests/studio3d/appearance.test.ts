import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_APPEARANCE_3D, PARTICLE_FORMS, defaultAppearance3D, normalizeAppearance3D, patchAppearance3D,
} from "../../src/studio3d/appearance/types";
import { AP_SLOTS, AppearanceUniforms, packAppearance } from "../../src/studio3d/appearance/uniforms";
import { appearanceLooks3D, appearancePresets3D, structurePresets3D } from "../../src/studio3d/appearance/presets";
import { APPEARANCE_FRAG, APPEARANCE_VERT } from "../../src/studio3d/appearance/shader";

const block = () => new Float32Array(AP_SLOTS * 4);
const slot = (data: Float32Array, i: number) => Array.from(data.slice(i * 4, i * 4 + 4));

test("defaults are off, complete and stable", () => {
  const a = defaultAppearance3D();
  assert.equal(a.enabled, false);
  assert.deepEqual(normalizeAppearance3D(a), a);
  assert.deepEqual(DEFAULT_APPEARANCE_3D, a);
});

test("normalize clamps, rejects bad values and ignores unknown keys", () => {
  const out = normalizeAppearance3D({ enabled: true, style: "Nope", core: { size: 99, sharpness: -4, profile: "Soft Point" }, glow: { color: "red", radius: 2 }, structure: { ramp: { stops: ["#fff"], mode: "Radial" }, enabled: true }, evil: 1 });
  assert.equal(out.style, "Luminous");
  assert.equal(out.core.size, 3);
  assert.equal(out.core.sharpness, 0);
  assert.equal(out.core.profile, "Soft Point");
  assert.equal(out.glow.color, "");
  assert.equal(out.glow.radius, 2);
  assert.deepEqual(out.structure.ramp.stops, DEFAULT_APPEARANCE_3D.structure.ramp.stops);
  assert.equal(out.structure.ramp.mode, "Radial");
  assert.equal("evil" in out, false);
  assert.deepEqual(normalizeAppearance3D("junk"), DEFAULT_APPEARANCE_3D);
});

test("patch merges deeply, replaces colour stops and ignores prototype keys", () => {
  const a = patchAppearance3D(undefined, { enabled: true, core: { size: 2 }, structure: { ramp: { stops: ["#ff0000", "#00ff00"] } } });
  assert.equal(a.enabled, true);
  assert.equal(a.core.size, 2);
  assert.equal(a.core.sharpness, DEFAULT_APPEARANCE_3D.core.sharpness);
  assert.deepEqual(a.structure.ramp.stops, ["#ff0000", "#00ff00"]);
  const hostile = JSON.parse('{"__proto__":{"polluted":true},"core":{"size":1.5}}');
  patchAppearance3D(a, hostile);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("packing: missing or disabled appearance writes zeros (classic shader path)", () => {
  const out = block().fill(7);
  assert.ok(packAppearance(undefined, out).every((v) => v === 0));
  assert.ok(packAppearance({ ...defaultAppearance3D(), enabled: false }, out.fill(7)).every((v) => v === 0));
});

test("packing: slots follow the documented layout", () => {
  const ap = patchAppearance3D(undefined, {
    enabled: true, seed: 42, quality: "Balanced", distribution: "Sparse", style: "Spark",
    mix: { core: 50, glow: 25, atmospheric: 15, spark: 10 },
    form: { kind: "Petal", share: 0.5 },
    structure: { enabled: true, ramp: { mode: "Axis", stops: ["#ff0000", "#00ff00", "#0000ff"] }, anim: { revealMode: "Dissolve", waveMode: "Radial" } },
  });
  const d = packAppearance(ap, block());
  assert.deepEqual(slot(d, 0), [1, 42, 5, 4]);
  const s3 = slot(d, 3);
  assert.equal(s3[0], 5, "Auto profile follows the Spark style (micro dot)");
  assert.ok(Math.abs(s3[1] - 0.5) < 1e-6 && Math.abs(s3[2] - 0.75) < 1e-6 && Math.abs(s3[3] - 0.9) < 1e-6, "cumulative mix thresholds");
  assert.equal(d[13 * 4 + 1], PARTICLE_FORMS.indexOf("Petal"));
  assert.equal(d[16 * 4], 1);
  assert.equal(slot(d, 25)[0], 3, "three ramp stops");
  assert.deepEqual(slot(d, 28).slice(0, 3), [1, 0, 0]);
  assert.deepEqual(slot(d, 30).slice(0, 3), [0, 0, 1]);
});

test("packing: structure off leaves every structure slot empty", () => {
  const d = packAppearance(patchAppearance3D(undefined, { enabled: true, structure: { enabled: false } }), block());
  for (let i = 16; i < AP_SLOTS; i++) assert.deepEqual(slot(d, i), [0, 0, 0, 0], `slot ${i}`);
});

test("every preset normalises to a stable, finite uniform block", () => {
  const all = [
    ...appearancePresets3D.map((p) => p.patch),
    ...structurePresets3D.map((p) => p.patch),
    ...appearanceLooks3D.map((p) => p.appearance),
  ];
  assert.equal(appearancePresets3D.length, 8);
  assert.equal(structurePresets3D.length, 7);
  assert.equal(appearanceLooks3D.length, 14);
  for (const patch of all) {
    const a = patchAppearance3D({ ...defaultAppearance3D(), enabled: true }, patch);
    assert.deepEqual(normalizeAppearance3D(a), a);
    const d = packAppearance(a, block());
    assert.ok(d.every(Number.isFinite));
    assert.equal(d[0], 1);
  }
});

test("AppearanceUniforms repacks only when the appearance object changes", () => {
  const u = new AppearanceUniforms();
  const a = patchAppearance3D(undefined, { enabled: true, core: { size: 2 } });
  const first = u.update(a);
  const copy = Array.from(first);
  first[5] = 123;
  assert.equal(u.update(a)[5], 123, "same object: cached block returned");
  const b = patchAppearance3D(a, { core: { size: 1.5 } });
  assert.notDeepEqual(Array.from(u.update(b)), copy);
  assert.equal(u.update(undefined)[0], 0);
  assert.equal(u.update(b), first, "one shared Float32Array, so renderer uniform references stay valid");
});

test("shaders declare the uniform block the packer fills", () => {
  assert.ok(APPEARANCE_VERT.includes(`uniform vec4 uAp[${AP_SLOTS}];`));
  assert.ok(APPEARANCE_VERT.startsWith("#version 300 es") && APPEARANCE_FRAG.startsWith("#version 300 es"));
  for (const name of ["uBeamOriginLen", "uBeamSideB", "uPalette", "uShape"]) assert.ok((APPEARANCE_VERT + APPEARANCE_FRAG).includes(name), name);
});
