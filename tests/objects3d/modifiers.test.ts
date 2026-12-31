import { test } from "node:test";
import assert from "node:assert/strict";
import { FAMILIES, shapeSpec } from "../../src/shader/objects3d/geometry/index.ts";
import { MODIFIERS, MODIFIER_PRESETS, MODIFIER_TYPES, cleanModifiers, compileModifiers, newModifier, type Modifier } from "../../src/shader/objects3d/modifiers.ts";
import { buildShape } from "../../src/shader/objects3d/runtime/geometry.js";
import { defaultScene, readScene } from "../../src/shader/objects3d/scene.ts";
import { familiesOf } from "../../src/shader/objects3d/shapes.ts";
import { inspect } from "./meshChecks.ts";

const SAMPLES = ["sphere", "cube", "star", "donut", "vase", "gem", "molecule"];
const mesh = (shape: string, mods: Modifier[]) => buildShape(FAMILIES, shapeSpec(shape, {}, mods));
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

function sound(data: Float32Array, label: string): void {
  const m = inspect(data, 9);
  assert.ok(m.finite && m.triangles > 0, `${label}: empty or not finite`);
  assert.ok(m.normalError < 1e-3, `${label}: normals ${m.normalError}`);
  assert.equal(m.holes, 0, `${label}: holes`);
}

test("every modifier changes the mesh and keeps it closed", () => {
  for (const type of MODIFIER_TYPES) {
    for (const shape of SAMPLES) {
      const before = mesh(shape, []), after = mesh(shape, [newModifier(type)]);
      sound(after, `${type} on ${shape}`);
      assert.ok(!same(before, after), `${type} did nothing to ${shape}`);
    }
  }
});

test("every control of every modifier has an effect", () => {
  for (const type of MODIFIER_TYPES) {
    const base = mesh("cube", [newModifier(type)]);
    for (const p of MODIFIERS[type].parameters) {
      const values =
        p.type === "number" ? [p.min!, p.max!] : p.type === "boolean" ? [!p.default] : p.options!.map((o) => o.value).filter((v) => v !== p.default);
      for (const value of values) {
        const out = mesh("cube", [newModifier(type, { [p.id]: value })]);
        sound(out, `${type}.${p.id}=${value}`);
      }
      assert.ok(values.some((value) => !same(base, mesh("cube", [newModifier(type, { [p.id]: value })]))), `${type}.${p.id} changes nothing`);
    }
  }
});

test("the order of the stack matters", () => {
  const twist = newModifier("twist"), taper = newModifier("taper");
  assert.ok(!same(mesh("cube", [twist, taper]), mesh("cube", [taper, newModifier("twist", { axis: "x" })])));
});

test("a switched-off modifier is skipped, and the preset comes back", () => {
  const off = { ...newModifier("twist"), on: false };
  assert.equal(shapeSpec("cube", {}, [off]), shapeSpec("cube"));
  assert.deepEqual(compileModifiers([off]), []);
});

test("an export names every modifier it needs", () => {
  const names = familiesOf(shapeSpec("cube", {}, [newModifier("twist"), newModifier("noise")]));
  assert.deepEqual([...names].sort(), ["modNoise", "modTwist", "prism"]);
});

test("ready-made stacks build", () => {
  for (const preset of MODIFIER_PRESETS) {
    for (const shape of SAMPLES) sound(mesh(shape, preset.stack.map(([type, values]) => newModifier(type, values))), `${preset.name} on ${shape}`);
  }
});

test("stored stacks are cleaned and survive a scene round trip", () => {
  assert.deepEqual(cleanModifiers([{ type: "nope" }, null, 4]), []);
  const [mod] = cleanModifiers([{ id: "a", type: "twist", on: false, values: { angle: 9999, junk: 1 } }]);
  assert.deepEqual(mod, { id: "a", type: "twist", on: false, values: { angle: 360 } });
  const scene = defaultScene();
  scene.objects[0]!.mods = [newModifier("bend", { angle: 40 })];
  assert.deepEqual(readScene(JSON.parse(JSON.stringify(scene))).objects[0]!.mods, scene.objects[0]!.mods);
});
