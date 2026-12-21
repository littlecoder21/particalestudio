import assert from "node:assert/strict";
import test from "node:test";
import { EASING_NAMES, EASINGS, ease, easingId } from "../../src/imageParticleStudio/animation/easing";
import { PlaybackController, evaluateKeys, layerClock, wrapTime } from "../../src/imageParticleStudio/animation/Timeline";
import { AnimationMixer } from "../../src/imageParticleStudio/animation/AnimationMixer";
import { formationTarget, localProgress, scatterVector, formationAlpha } from "../../src/imageParticleStudio/animation/FormationEngine";
import { defaultFormation, defaultProject, makeLayer, newId } from "../../src/imageParticleStudio/core/defaults";
import type { AnimLayer, ImageProject, Keyframe } from "../../src/imageParticleStudio/core/types";
import { FORMATION_MODES, SCATTER_SHAPES } from "../../src/imageParticleStudio/core/types";

const key = (t: number, v: number, e: Keyframe["ease"] = "linear"): Keyframe => ({ t, v, ease: e });
const animLayer = (patch: Partial<AnimLayer> = {}): AnimLayer => ({ id: newId("al"), name: "a", enabled: true, weight: 1, blend: "override", delay: 0, speed: 1, loop: "none", repeat: 0, reverse: false, duration: 2, tracks: [], ...patch });

test("easings: every curve starts at 0, ends at 1 and stays finite", () => {
  for (const name of EASING_NAMES) {
    assert.ok(Math.abs(EASINGS[name](0)) < 1e-9, `${name}(0)`);
    assert.ok(Math.abs(EASINGS[name](1) - 1) < 1e-9, `${name}(1)`);
    for (let t = 0; t <= 1; t += 0.05) assert.ok(Number.isFinite(EASINGS[name](t)));
  }
  assert.equal(ease("linear", 2), 1);
  assert.equal(ease("linear", -1), 0);
  assert.equal(easingId("linear"), 0);
  assert.equal(easingId("outBounce"), EASING_NAMES.length - 1);
});

test("keyframes: hold before and after, interpolate with the segment's easing", () => {
  const keys = [key(1, 10), key(3, 30, "inQuad"), key(4, 0)];
  assert.equal(evaluateKeys(keys, 0), 10);
  assert.equal(evaluateKeys(keys, 5), 0);
  assert.equal(evaluateKeys(keys, 2), 20); // linear segment 10→30
  assert.equal(evaluateKeys(keys, 3.5), 30 + (0 - 30) * 0.25); // inQuad uses the key at t=3
  assert.equal(evaluateKeys([], 1), undefined);
});

test("layer clock: delay, loop, ping-pong, repeat and reverse", () => {
  const base = { delay: 0, speed: 1, reverse: false, loop: "none" as const, repeat: 0, duration: 2 };
  assert.deepEqual(layerClock({ ...base, delay: 1 }, 0.5), { local: 0, started: false, finished: false });
  assert.deepEqual(layerClock(base, 5), { local: 2, started: true, finished: true });
  assert.equal(layerClock({ ...base, loop: "loop" }, 5).local, 1);
  assert.equal(layerClock({ ...base, loop: "pingpong" }, 3).local, 1);
  assert.equal(layerClock({ ...base, loop: "pingpong" }, 3.5).local, 0.5);
  const finite = layerClock({ ...base, loop: "loop", repeat: 1 }, 7);
  assert.equal(finite.finished, true);
  assert.equal(layerClock({ ...base, reverse: true }, 0.5).local, 1.5);
  assert.equal(layerClock({ ...base, speed: 2 }, 0.5).local, 1);
  assert.equal(wrapTime(5, 4, "loop"), 1);
  assert.equal(wrapTime(5, 4, "pingpong"), 3);
  assert.equal(wrapTime(5, 4, "none"), 4);
});

function projectWith(layers: AnimLayer[]): ImageProject {
  const p = defaultProject("3d");
  const layer = makeLayer("L", []);
  p.layers = [layer];
  p.activeLayer = layer.id;
  p.timeline.layers = layers;
  return p;
}

test("mixer: override, weights, additive blending and layer order", () => {
  const p = projectWith([]);
  const path = `layer.${p.layers[0].id}.formation.progress`;
  const a = animLayer({ tracks: [{ id: "t1", path, enabled: true, keys: [key(0, 0), key(2, 1)] }] });
  const b = animLayer({ weight: 0.5, tracks: [{ id: "t2", path, enabled: true, keys: [key(0, 0), key(2, 0)] }] });
  p.timeline.layers = [a, b];
  const play = new PlaybackController(p.timeline);
  play.seek(1);
  const mixer = new AnimationMixer();
  assert.equal(mixer.evaluate(p, play, 0).get(path, 99), 0.25); // 0.5 from layer a, pulled halfway to 0 by layer b
  p.timeline.layers = [animLayer({ blend: "additive", weight: 1, tracks: [{ id: "t3", path: "camera.yaw", enabled: true, keys: [key(0, 2), key(2, 4)] }] })];
  const yaw = p.camera.yaw;
  assert.ok(Math.abs(mixer.evaluate(p, play, 0).get("camera.yaw", 0) - (yaw + 1)) < 1e-9);
  p.timeline.layers = [];
  assert.equal(mixer.evaluate(p, play, 0).get(path, 7), 7, "no animation → base value untouched");
});

test("mixer: runtime tweens finish, report, and hold their value until released", () => {
  const p = projectWith([]);
  const path = `layer.${p.layers[0].id}.formation.progress`;
  const play = new PlaybackController(p.timeline);
  const mixer = new AnimationMixer();
  const done: number[] = [];
  mixer.onTweenDone = (_p, v) => done.push(v);
  mixer.tween(path, 0, 1, 1, "linear");
  assert.ok(Math.abs(mixer.evaluate(p, play, 0.5).get(path, -1) - 0.5) < 1e-9);
  assert.equal(mixer.evaluate(p, play, 0.6).get(path, -1), 1);
  assert.deepEqual(done, [1]);
  assert.equal(mixer.evaluate(p, play, 1).get(path, -1), 1, "held after finishing");
  mixer.release(path);
  assert.equal(mixer.evaluate(p, play, 0).get(path, -1), -1);
});

test("playback: loop wraps, one-shot stops, triggers restart layers", () => {
  const p = projectWith([animLayer({ id: "L1" })]);
  p.timeline.duration = 4;
  p.timeline.loop = "none";
  p.timeline.triggers = [{ id: "t", event: "pointerdown", action: "playLayer", layerId: "L1" }, { id: "u", event: "pointerup", action: "stopLayer", layerId: "L1" }];
  const play = new PlaybackController(p.timeline);
  play.play();
  play.advance(5);
  assert.equal(play.playing, false);
  assert.equal(play.position, 4);
  play.seek(1.5);
  play.fire("pointerdown");
  assert.equal(play.timeFor("L1"), 0);
  play.advance(0.5);
  assert.equal(play.timeFor("L1"), 0.5);
  play.fire("pointerup");
  assert.equal(play.isStopped("L1"), true);
  p.timeline.loop = "loop";
  const looping = new PlaybackController(p.timeline);
  looping.play();
  looping.advance(9);
  assert.ok(Math.abs(looping.position - 1) < 1e-9);
});

const particle = (rand: [number, number, number] = [0.3, 0.6, 0.8]) => ({ home: [0.5, -0.25, 0.1] as [number, number, number], rand, group: 2, luma: 0.4, depth: 0.7, edge: 0.2 });
const env = { aspect: 1.5, depthScatter: 1 };

test("formation: fully formed particles sit exactly on the image, for every mode", () => {
  for (const mode of FORMATION_MODES) {
    const f = { ...defaultFormation(), mode };
    const t = formationTarget(f, 1, particle(), env);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(t[i] - particle().home[i]) < 1e-9, `${mode} axis ${i}: ${t[i]}`);
  }
});

test("formation: dispersed particles move away, scatter shapes stay bounded, 2D keeps z flat", () => {
  for (const mode of FORMATION_MODES) {
    const f = { ...defaultFormation(), mode, strength: 2 };
    const t = formationTarget(f, 0, particle(), env);
    assert.ok(Math.hypot(t[0] - 0.5, t[1] + 0.25, t[2] - 0.1) > 0.05, `${mode} must leave the image`);
    assert.ok(t.every(Number.isFinite));
  }
  for (const shape of SCATTER_SHAPES) {
    for (const r of [[0, 0, 0], [1, 1, 1], [0.5, 0.5, 0.5], [0.2, 0.9, 0.1]] as [number, number, number][]) {
      const v = scatterVector(shape, r, 1);
      assert.ok(v.every((c) => Math.abs(c) <= 1.0001), `${shape} ${r}`);
    }
  }
  const flat = formationTarget({ ...defaultFormation(), mode: "assemble", strength: 3 }, 0, particle(), { aspect: 1, depthScatter: 0 });
  assert.equal(flat[2], 0 + 0, "assemble in 2D scatters in the picture plane only");
});

test("formation: stagger makes some particles start late but everyone arrives by progress 1", () => {
  const f = { ...defaultFormation(), stagger: 0.6, staggerBy: "random" as const, easing: "linear" as const };
  const early = particle([0.05, 0.5, 0.5]), late = particle([0.95, 0.5, 0.5]);
  assert.ok(localProgress(f, 0.3, early, env) > localProgress(f, 0.3, late, env));
  assert.equal(localProgress(f, 1, late, env), 1);
  assert.equal(localProgress(f, 0, early, env), 0);
  assert.ok(Math.abs(formationAlpha({ fade: 0.8 }, 0) - 0.2) < 1e-12);
});
