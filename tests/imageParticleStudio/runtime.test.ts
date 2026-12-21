import assert from "node:assert/strict";
import test from "node:test";
import { applyOverlay } from "../../src/imageParticleStudio/animation/applyOverlay";
import { AnimationMixer, Overlay } from "../../src/imageParticleStudio/animation/AnimationMixer";
import { PlaybackController } from "../../src/imageParticleStudio/animation/Timeline";
import { defaultDeformer, defaultForce, defaultProject, makeLayer } from "../../src/imageParticleStudio/core/defaults";
import { DEFORMER_TYPES, FORCE_TYPES, FORMATION_MODES, INTERACTION_MODES, SCATTER_SHAPES, SHAPES, COLOR_MODES, STAGGER_BY } from "../../src/imageParticleStudio/core/types";
import { EASING_NAMES } from "../../src/imageParticleStudio/animation/easing";
import { AdaptiveQuality, QUALITY_PRESETS, activeCount, applyQuality, capFraction } from "../../src/imageParticleStudio/rendering/quality";
import {
  COLOR_MODE_ID, SHAPE_ID, createDeformerPack, createForcePack, interactionId, lightVector, packDeformers, packForces, packPalette, parseColor,
} from "../../src/imageParticleStudio/rendering/uniformPacking";
import { GLSL_COMMON, GLSL_DEFORM, GLSL_FORCES, GLSL_FORMATION, MAX_DEFORMERS, MAX_FORCES } from "../../src/imageParticleStudio/rendering/shaderChunks";
import { FIELD_VS, PARTICLE_FS, PARTICLE_VS, SIM_VS } from "../../src/imageParticleStudio/rendering/shaders";

test("applyOverlay: copy-on-write, project untouched, deformers/forces/camera/layers addressed", () => {
  const p = defaultProject("3d");
  const layer = makeLayer("L", ["a"]);
  const d = defaultDeformer("twist");
  layer.deformers = [d];
  p.layers = [layer];
  const f = defaultForce("wind");
  p.forces = [f];
  const before = JSON.stringify(p);
  const o = new Overlay();
  o.values.set(`layer.${layer.id}.appearance.size`, 3.5);
  o.values.set(`layer.${layer.id}.deformer.${d.id}.strength`, -1.25);
  o.values.set(`layer.${layer.id}.deformer.${d.id}.direction.1`, 0.5);
  o.values.set(`force.${f.id}.strength`, 2.5);
  o.values.set("camera.yaw", 1.1);
  o.values.set("camera.target.0", 0.7);
  o.values.set("environment.dispersion.amount", 0.2);
  o.values.set("layer.nope.appearance.size", 9);
  o.values.set(`layer.${layer.id}.appearance.shape`, 5 as never);
  const out = applyOverlay(p, o);
  assert.equal(out.layers[0].appearance.size, 3.5);
  assert.equal(out.layers[0].deformers[0].strength, -1.25);
  assert.equal(out.layers[0].deformers[0].direction[1], 0.5);
  assert.equal(out.forces[0].strength, 2.5);
  assert.equal(out.camera.yaw, 1.1);
  assert.equal(out.camera.target[0], 0.7);
  assert.equal(out.environment.dispersion.amount, 0.2);
  assert.equal(out.layers[0].appearance.shape, p.layers[0].appearance.shape, "non-numeric values are never overwritten");
  assert.equal(JSON.stringify(p), before, "the source project is not mutated");
  assert.equal(out.layers[0].formation, p.layers[0].formation, "untouched branches are shared");
  assert.equal(applyOverlay(p, new Overlay()), p, "empty overlay returns the project itself");
});

test("applyOverlay works with the mixer: tweened formation progress reaches the effective layer", () => {
  const p = defaultProject("2d");
  const layer = makeLayer("L", ["a"]);
  layer.formation.progress = 0;
  p.layers = [layer];
  const mixer = new AnimationMixer();
  const play = new PlaybackController(p.timeline);
  mixer.tween(`layer.${layer.id}.formation.progress`, 0, 1, 1, "linear");
  let eff = applyOverlay(p, mixer.evaluate(p, play, 0.5));
  assert.ok(Math.abs(eff.layers[0].formation.progress - 0.5) < 1e-9);
  eff = applyOverlay(p, mixer.evaluate(p, play, 0.6));
  assert.equal(eff.layers[0].formation.progress, 1);
  assert.equal(p.layers[0].formation.progress, 0);
});

test("shader id tables match the TypeScript enums (drift guard)", () => {
  assert.equal(SHAPES.length, Object.keys(SHAPE_ID).length);
  SHAPES.forEach((s, i) => assert.equal(SHAPE_ID[s], i));
  COLOR_MODES.forEach((s, i) => assert.equal(COLOR_MODE_ID[s], i));
  INTERACTION_MODES.forEach((m, i) => assert.equal(interactionId(m), i));
  for (let i = 0; i < DEFORMER_TYPES.length; i++) assert.ok(new RegExp(`type == ${i}\\b`).test(GLSL_DEFORM), `deformer ${DEFORMER_TYPES[i]} (${i}) has a branch`);
  for (let i = 0; i < FORCE_TYPES.length - 2; i++) assert.ok(new RegExp(`type == ${i}\\b`).test(GLSL_FORCES), `force ${FORCE_TYPES[i]} (${i}) has a branch`);
  assert.equal(FORCE_TYPES[12], "floor");
  assert.equal(FORCE_TYPES[13], "sphere");
  assert.ok(/type == 12/.test(SIM_VS) && /type == 13/.test(SIM_VS), "colliders handled in the simulation shader");
  for (let i = 0; i < INTERACTION_MODES.length; i++) assert.ok(new RegExp(`mode == ${i}\\b`).test(GLSL_FORCES + SIM_VS), `interaction ${INTERACTION_MODES[i]}`);
  // Formation: mode ids used by the shader are the indices of FORMATION_MODES.
  assert.deepEqual([...FORMATION_MODES], ["assemble", "spiral", "flow", "converge", "explode", "expand", "compress", "directional", "dissolve"]);
  assert.ok(/mode == 0\) return mix\(st \+ S/.test(GLSL_FORMATION) && /mode == 3\)/.test(GLSL_FORMATION) && /mode == 2\)/.test(GLSL_FORMATION));
  assert.deepEqual([...SCATTER_SHAPES], ["sphere", "box", "plane", "disc", "shell"]);
  assert.deepEqual([...STAGGER_BY], ["random", "x", "y", "radial", "luma", "depth", "group", "edge"]);
  // Easing ids: the GLSL ease() switch covers every named easing.
  for (let i = 0; i < EASING_NAMES.length; i++) assert.ok(new RegExp(`id == ${i}\\b|return easeBounce`).test(GLSL_COMMON), `easing ${EASING_NAMES[i]}`);
  assert.equal(EASING_NAMES.length, 16);
  assert.equal(MAX_DEFORMERS, 8);
  assert.equal(MAX_FORCES, 8);
  for (const src of [SIM_VS, PARTICLE_VS, PARTICLE_FS, FIELD_VS]) assert.ok(src.startsWith("#version 300 es"));
});

test("packing: every deformer / force type packs to finite numbers, disabled ones are skipped, limits hold", () => {
  const pack = createDeformerPack();
  const list = DEFORMER_TYPES.map((t) => defaultDeformer(t));
  list[3].enabled = false;
  packDeformers(list, pack);
  assert.equal(pack.n, MAX_DEFORMERS);
  for (const arr of [pack.A, pack.B, pack.C, pack.D, pack.E]) assert.ok(arr.every(Number.isFinite));
  assert.equal(pack.A[0], 0);
  assert.equal(pack.A[3 * 4], 4, "disabled deformer #3 is skipped, so slot 3 holds type #4");
  const fp = createForcePack();
  packForces(FORCE_TYPES.map((t) => defaultForce(t)), fp);
  assert.equal(fp.n, MAX_FORCES);
  for (const arr of [fp.A, fp.B, fp.C, fp.D]) assert.ok(arr.every(Number.isFinite));
  const pal = new Float32Array(24);
  assert.equal(packPalette(["#ff0000", "#00ff00", "bad"], pal), 3);
  assert.deepEqual([pal[0], pal[1], pal[2]], [1, 0, 0]);
  assert.equal(packPalette([], pal), 1);
  assert.deepEqual(parseColor("#fff"), [1, 1, 1]);
  assert.deepEqual(parseColor("nonsense", [0.2, 0.3, 0.4]), [0.2, 0.3, 0.4]);
  const L = lightVector(0.4, 0.7);
  assert.ok(Math.abs(Math.hypot(...L) - 1) < 1e-9);
});

test("quality presets and adaptive level of detail", () => {
  assert.ok(QUALITY_PRESETS.low.particleCap < QUALITY_PRESETS.medium.particleCap && QUALITY_PRESETS.medium.particleCap < QUALITY_PRESETS.high.particleCap && QUALITY_PRESETS.high.particleCap < QUALITY_PRESETS.ultra.particleCap);
  const r = applyQuality(defaultProject().render, "low");
  assert.equal(r.quality, "low");
  assert.equal(r.postFx, false);
  assert.equal(applyQuality(r, "custom").particleCap, r.particleCap);
  assert.equal(capFraction(1_000_000, 250_000), 0.25);
  assert.equal(capFraction(1000, 250_000), 1);
  assert.equal(activeCount(100_000, 1), 100_000);
  assert.ok(activeCount(100_000, 0.5) >= 50_000 && activeCount(100_000, 0.5) < 52_000);
  assert.equal(activeCount(100, 0), 15);
  const a = new AdaptiveQuality();
  a.reset();
  for (let i = 0; i < 400; i++) a.update(50, 50, true);
  assert.ok(a.fraction < 0.8, `slow frames must thin the image (${a.fraction})`);
  const low = a.fraction;
  for (let i = 0; i < 2000; i++) a.update(6, 50, true);
  assert.ok(a.fraction > low + 0.1, "fast frames restore detail");
  const b = new AdaptiveQuality();
  for (let i = 0; i < 300; i++) b.update(200, 50, false);
  assert.equal(b.fraction, 1, "adaptive off never thins");
  for (let i = 0; i < 5000; i++) a.update(250, 50, true);
  assert.ok(a.fraction >= 0.15, "never thins below the floor");
});
