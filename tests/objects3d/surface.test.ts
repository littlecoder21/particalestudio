import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS, MATERIALS, MATERIAL_MAP, materialProgram, type MaterialKind } from "../../src/shader/objects3d/materials";
import { applyMaterial, defaultScene, makeObject, readScene } from "../../src/shader/objects3d/scene";
import { TEXTURE_PARAMS, cleanSurface, cleanTexture, surfaceParams, surfaceSchema, surfaceUniforms } from "../../src/shader/objects3d/surface";

const kinds = Object.keys(KINDS) as MaterialKind[];

test("an untouched material keeps the plain shader", () => {
  for (const material of MATERIALS) {
    const fx = surfaceUniforms(material, {}, null);
    assert.equal(fx === null, material.surface === undefined, material.id);
  }
});

test("every kind has its own control list with unique ids", () => {
  for (const kind of kinds) {
    const ids = surfaceSchema(kind).map((p) => p.id);
    assert.equal(new Set(ids).size, ids.length, kind);
    assert.ok(ids.includes("opacity") && ids.includes("emission"), kind);
  }
});

test("every uniform the editor sends exists in the extended shaders", () => {
  const declared = new Set<string>();
  for (const kind of kinds) {
    for (const mapping of [null, "wrap", "front", "reflect", "inside"] as const) {
      const { vs, fs } = materialProgram(kind, mapping, true);
      for (const [, name] of `${vs}\n${fs}`.matchAll(/uniform\s+\w+\s+(\w+)/g)) declared.add(name!);
    }
  }
  const sent = Object.keys(surfaceUniforms(MATERIAL_MAP.ceramic!, {}, null)!);
  for (const name of sent) assert.ok(declared.has(name), name);
});

test("stored controls are limited to what the material offers, and picking a material resets them", () => {
  const chrome = MATERIAL_MAP.chrome!;
  assert.deepEqual(cleanSurface(chrome, { sss: 1, specular: 9, nonsense: 3, metallic: 1 }), { specular: 1 });
  assert.deepEqual(cleanTexture({ rotate: 90, contrast: 1, blend: "x" }), { rotate: 90 });
  const item = makeObject("cube", "chrome", { surface: { specular: 0.5 }, tex: { rotate: 45 } });
  const next = applyMaterial(item, "gold");
  assert.deepEqual(next.surface, {});
  assert.deepEqual(next.tex, { rotate: 45 });
});

test("preset materials reset to their own values", () => {
  const ceramic = MATERIAL_MAP.ceramic!;
  assert.equal(surfaceParams(ceramic).find((p) => p.id === "clearcoat")!.default, ceramic.surface!.clearcoat);
  assert.deepEqual(cleanSurface(ceramic, { clearcoat: ceramic.surface!.clearcoat }), {});
});

test("scenes saved before these controls still load", () => {
  const old = JSON.parse(JSON.stringify(defaultScene()));
  for (const object of old.objects) {
    delete object.surface;
    delete object.tex;
  }
  for (const object of readScene(old).objects) {
    assert.deepEqual(object.surface, {});
    assert.deepEqual(object.tex, {});
  }
  assert.ok(TEXTURE_PARAMS.length > 0);
});
