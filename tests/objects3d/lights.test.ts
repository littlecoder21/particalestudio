import assert from "node:assert/strict";
import { test } from "node:test";
import { LIGHT_PARAMS, LIGHT_PRESETS, cleanLights, compileLights, presetOf } from "../../src/shader/objects3d/lights";
import { KINDS, materialProgram, type MaterialKind } from "../../src/shader/objects3d/materials";
import { buildRuntimeScene, defaultScene, readScene } from "../../src/shader/objects3d/scene";

test("untouched lights add nothing to a scene", () => {
  assert.deepEqual(compileLights({}), { light: null, gradient: null, ground: null });
  const runtime = buildRuntimeScene(defaultScene(), () => null);
  assert.equal(runtime.light, undefined);
  assert.equal(runtime.ground, undefined);
});

test("presets only use known controls within their limits", () => {
  for (const preset of LIGHT_PRESETS) {
    assert.deepEqual(cleanLights(preset.values), preset.values, preset.id);
    assert.equal(presetOf(preset.values), preset.id);
  }
  assert.equal(presetOf({ keyIntensity: 2.4 }), "");
});

test("every light uniform is declared by the lit shaders", () => {
  const declared = new Set<string>();
  for (const kind of Object.keys(KINDS) as MaterialKind[]) {
    const { fs } = materialProgram(kind, null, false, true);
    for (const [, name] of fs.matchAll(/uniform\s+\w+\s+(\w+)/g)) declared.add(name!);
  }
  for (const name of Object.keys(compileLights({ keyIntensity: 2 }).light!)) assert.ok(declared.has(name), name);
});

test("floor and gradient need a backdrop to be drawn on", () => {
  const lights = { ground: true, gradient: true };
  const shown = buildRuntimeScene({ ...defaultScene(), backdrop: "studio", lights }, () => null);
  assert.ok(shown.ground && shown.bg2);
  assert.match(shown.backdrop!.fs, /uShadow/);
  const clear = buildRuntimeScene({ ...defaultScene(), backdrop: "none", lights }, () => null);
  assert.equal(clear.ground, undefined);
  assert.equal(clear.bg2, undefined);
});

test("stored lights are cleaned when a scene loads", () => {
  const stored = { ...defaultScene(), lights: { keyIntensity: 99, nonsense: 1, keyColor: "red", ground: true } };
  assert.deepEqual(readScene(stored).lights, { keyIntensity: 2.5, ground: true });
  const old = JSON.parse(JSON.stringify(defaultScene()));
  delete old.lights;
  assert.deepEqual(readScene(old).lights, {});
  assert.ok(LIGHT_PARAMS.length > 30);
});
