import assert from "node:assert/strict";
import { test } from "node:test";
import { record, redo, startHistory, undo } from "../../src/shader/objects3d/history";
import { readLibrary, wearLook } from "../../src/shader/objects3d/library";
import { buildRuntimeScene, defaultScene, makeObject, readScene, shuffleScene } from "../../src/shader/objects3d/scene";
import { canFollow, cleanPose, compileTransform, editPose, quaternionOf, followersOf, moveSpots } from "../../src/shader/objects3d/transform";

const cube = (patch = {}) => makeObject("cube", "plastic", patch);
const sceneOf = (objects: ReturnType<typeof cube>[]) => ({ ...defaultScene(), objects });
const build = (objects: ReturnType<typeof cube>[]) => buildRuntimeScene(sceneOf(objects), () => null);

test("an object at rest carries no transform", () => {
  assert.equal(compileTransform({}, -1), null);
  assert.equal(build([cube()]).objects[0]!.t, undefined);
});

test("setting an angle holds the object still", () => {
  assert.deepEqual(editPose({}, "rotY", 40), { hold: true, rotY: 40 });
  assert.deepEqual(editPose({}, "posX", 1), { posX: 1 });
  assert.deepEqual(cleanPose({ scaleX: 9, posY: "no", nonsense: 1 }), { scaleX: 3 });
});

test("rotations are unit quaternions", () => {
  for (const angles of [[0, 0, 0], [90, 0, 0], [30, -120, 175], [180, 180, 180]]) {
    const q = quaternionOf(angles[0]!, angles[1]!, angles[2]!);
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-3, String(angles));
  }
  assert.deepEqual(quaternionOf(0, 0, 0), [0, 0, 0, 1]);
});

test("a chain of parents can never close into a ring", () => {
  const list = [{ id: "a", parent: "" }, { id: "b", parent: "a" }, { id: "c", parent: "b" }];
  assert.equal(canFollow(list, "a", "c"), false);
  assert.equal(canFollow(list, "a", "a"), false);
  assert.equal(canFollow(list, "c", "a"), true);
  const ring = [cube({ id: "a", parent: "b" }), cube({ id: "b", parent: "a" }), cube({ id: "c", parent: "gone" })];
  const parents = readScene(sceneOf(ring)).objects.map((o) => o.parent);
  assert.ok(parents[0] === "" || parents[1] === "");
  assert.equal(parents[2], "");
});

test("hidden objects stay out of the runtime and followers point at the right one", () => {
  const runtime = build([cube({ id: "a", hidden: true }), cube({ id: "b" }), cube({ id: "c", parent: "b" }), cube({ id: "d", parent: "a", locked: true })]);
  assert.deepEqual(runtime.objects.map((o) => o.id), ["b", "c", "d"]);
  assert.equal(runtime.objects[1]!.t!.parent, 0);
  assert.equal(runtime.objects[2]!.t, undefined, "a hidden parent leaves its child on its own");
  assert.equal(runtime.objects[2]!.lock, 1);
});

test("shuffle leaves locked objects alone", () => {
  const kept = cube({ id: "k", locked: true });
  assert.equal(shuffleScene(sceneOf([kept, cube()])).objects[0], kept);
});

test("scenes saved before these fields still load", () => {
  const old = JSON.parse(JSON.stringify(defaultScene()));
  delete old.snap;
  for (const object of old.objects) for (const key of ["name", "hidden", "locked", "pose", "parent"]) delete object[key];
  const scene = readScene(old);
  assert.equal(scene.snap, false);
  for (const object of scene.objects) assert.deepEqual([object.name, object.hidden, object.locked, object.pose, object.parent], ["", false, false, {}, ""]);
});

test("undo and redo walk the recorded states, and a new edit drops the redo path", () => {
  let h = record(record(startHistory(1), 2), 3);
  h = undo(h);
  assert.equal(h.present, 2);
  assert.equal(redo(h).present, 3);
  h = record(h, 9);
  assert.equal(redo(h).present, 9);
  assert.equal(undo(undo(undo(h))).present, 1);
});

test("saved looks are cleaned on load and can be worn in parts", () => {
  const item = makeObject("star", "gold", { geo: {}, size: 1.4 });
  const library = readLibrary({ looks: [{ name: "Gold star", item }, { name: "broken", item: { shape: "nope" } }], lights: [{ name: "", values: { keyIntensity: 9 } }], scenes: [{ name: "bad", scene: 4 }] });
  assert.equal(library.looks.length, 1);
  assert.equal(library.lights[0]!.name, "Untitled");
  assert.deepEqual(library.lights[0]!.values, { keyIntensity: 2.5 });
  assert.equal(library.scenes.length, 0);
  const target = cube({ name: "mine", x: 0.2 });
  const shapeOnly = wearLook(target, library.looks[0]!.item, "shape");
  assert.deepEqual([shapeOnly.shape, shapeOnly.material, shapeOnly.name, shapeOnly.x], ["star", "plastic", "mine", 0.2]);
  const all = wearLook(target, library.looks[0]!.item, "all");
  assert.deepEqual([all.shape, all.material, all.size, all.id], ["star", "gold", 1.4, target.id]);
});

test("moving a parent's spot takes everything that follows it along", () => {
  const list = [
    { id: "a", parent: "", x: 0.3, y: 0.5 },
    { id: "b", parent: "a", x: 0.6, y: 0.5 },
    { id: "c", parent: "b", x: 0.9, y: 0.2 },
    { id: "d", parent: "", x: 0.1, y: 0.1 },
  ];
  assert.deepEqual([...followersOf(list, "a")].sort(), ["b", "c"]);
  const moved = moveSpots(list, new Map([["a", { x: 0.5, y: 0.4 }]]));
  assert.deepEqual(moved.map((o) => [o.id, +o.x.toFixed(2), +o.y.toFixed(2)]), [["a", 0.5, 0.4], ["b", 0.8, 0.4], ["c", 1, 0.1], ["d", 0.1, 0.1]]);
});
