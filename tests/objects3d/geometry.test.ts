import { test } from "node:test";
import assert from "node:assert/strict";
import { FAMILIES, cleanGeometry, geometryParams, geometryValues, shapeSpec } from "../../src/shader/objects3d/geometry/index.ts";
import { DEFINITIONS } from "../../src/shader/objects3d/geometry/definitions.ts";
import { buildShape, rawShape } from "../../src/shader/objects3d/runtime/geometry.js";
import { defaultScene, readScene } from "../../src/shader/objects3d/scene.ts";
import { SHAPES } from "../../src/shader/objects3d/shapes.ts";
import type { ParamValues } from "../../src/shader/objects3d/params.ts";
import { inspect } from "./meshChecks.ts";

/* the seashell preset has always had an open mouth */
const OPEN = new Set(["seashell"]);

function sound(id: string, geo: ParamValues, label: string): void {
  const mesh = inspect(buildShape(FAMILIES, shapeSpec(id, geo)), 9);
  assert.ok(mesh.finite && mesh.triangles > 0, `${label}: empty or not finite`);
  assert.ok(mesh.normalError < 1e-3, `${label}: normals`);
  assert.ok(mesh.volume > 0, `${label}: inside out`);
  if (!OPEN.has(id)) assert.equal(mesh.holes, 0, `${label}: holes`);
}

test("every shape has controls, and an untouched shape is the original preset", () => {
  for (const shape of SHAPES) {
    assert.ok(geometryParams(shape.id).length > 0, shape.id);
    assert.equal(shapeSpec(shape.id), shape.spec(), shape.id);
    const defaults = Object.fromEntries(geometryParams(shape.id).map((p) => [p.id, p.default]));
    assert.equal(shapeSpec(shape.id, defaults), shape.spec(), `${shape.id} at defaults`);
  }
});

test("edited shapes start from what the preset looks like", () => {
  for (const shape of SHAPES) {
    const preset = inspect(rawShape(FAMILIES, shape.spec()));
    const edited = inspect(rawShape(FAMILIES, DEFINITIONS[shape.id]!.build(geometryValues(shape.id)).shape));
    edited.size.forEach((size, axis) => assert.ok(Math.abs(size - preset.size[axis]!) < 0.01, `${shape.id} axis ${axis}: ${size} vs ${preset.size[axis]}`));
    if (!OPEN.has(shape.id)) assert.equal(edited.holes, 0, shape.id);
  }
});

test("shapes stay closed at the ends of every range", () => {
  for (const shape of SHAPES) {
    for (const end of ["min", "max"] as const) {
      const geo: ParamValues = {};
      for (const p of geometryParams(shape.id)) {
        if (p.type === "number") geo[p.id] = p[end]!;
        else if (p.type === "boolean") geo[p.id] = end === "max";
      }
      sound(shape.id, geo, `${shape.id} ${end}`);
    }
  }
});

test("a changed dimension changes the built size", () => {
  const size = (geo: ParamValues) => inspect(buildShape(FAMILIES, shapeSpec("cylinder", geo)), 9).size;
  assert.ok(size({ height: 1.4 })[1] > size({ height: 0.6 })[1] * 1.5);
});

test("stored values are cleaned and equal values share one mesh", () => {
  assert.deepEqual(cleanGeometry("sphere", { radius: 99, nope: 1, widthSegments: "x" }), { radius: 0.9 });
  assert.equal(shapeSpec("sphere", { radius: 0.4 }), shapeSpec("sphere", { radius: 0.4 }));
});

test("scenes keep geometry, and scenes saved before it still load", () => {
  const scene = defaultScene();
  scene.objects[0]!.geo = { corner: 0.3 };
  assert.deepEqual(readScene(JSON.parse(JSON.stringify(scene))).objects[0]!.geo, { corner: 0.3 });
  const old = JSON.parse(JSON.stringify(defaultScene()));
  for (const o of old.objects) delete o.geo;
  assert.deepEqual(readScene(old).objects[0]!.geo, {});
});
