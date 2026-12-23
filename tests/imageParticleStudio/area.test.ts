/** Areas (which part of the picture emits or disperses) and the animated dispersion settings. */
import assert from "node:assert/strict";
import test from "node:test";
import { areaKey, areaWeight, bakeArea, decodePaint, encodePaint, isPaintString, PAINT_CHARS, paintDab } from "../../src/imageParticleStudio/core/area";
import { defaultArea, defaultDepth, defaultEmitter, defaultEnvironment, defaultProject, defaultSampling } from "../../src/imageParticleStudio/core/defaults";
import { dispersionSettleTime, emitterSourceKey, projectSettleTime } from "../../src/imageParticleStudio/core/emitter";
import type { ParticleBuffer } from "../../src/imageParticleStudio/core/ParticleBuffer";
import { STATIC_STRIDE } from "../../src/imageParticleStudio/core/ParticleBuffer";
import { parseProject, serializeProject } from "../../src/imageParticleStudio/core/project";
import { AREA_GRID, DISPERSE_STYLES } from "../../src/imageParticleStudio/core/types";
import type { AreaMask, Emitter } from "../../src/imageParticleStudio/core/types";
import type { RGBAImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import { buildEmitterPool, clampEmitterCount } from "../../src/imageParticleStudio/image/EmitterSources";
import { sampleImage } from "../../src/imageParticleStudio/image/ImageSampler";
import { applyPreset, capturePatch } from "../../src/imageParticleStudio/presets/applyPreset";
import { BUILTIN_PRESETS, PRESET_CATEGORIES } from "../../src/imageParticleStudio/presets/builtin";
import { addLayerWithAsset, setParamByPath } from "../../src/imageParticleStudio/state/operations";

const area = (patch: Partial<AreaMask>): AreaMask => ({ ...defaultArea(), ...patch });
const asset = () => ({ id: "a1", name: "x", kind: "image" as const, width: 8, height: 8, dataUrl: "data:image/png;base64,AA==" });
const project = () => addLayerWithAsset(defaultProject("2d"), asset());

/** A fully opaque picture, so every part of it can be chosen. */
async function fullBuffer(): Promise<ParticleBuffer> {
  const w = 96, h = 96;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) { data[i * 4] = 40 + (i % 160); data[i * 4 + 1] = 90; data[i * 4 + 2] = 160; data[i * 4 + 3] = 255; }
  const image: RGBAImage = { width: w, height: h, data };
  const r = await sampleImage({
    image,
    sampling: { ...defaultSampling(), count: 6000, resolution: 96, background: { mode: "none" as never, threshold: 0.1, feather: 0 } },
    depth: { ...defaultDepth(), method: "none" as never },
  });
  return r.buffer;
}

/** Image-space x (0..1) of every launch point of a pool. */
function launchU(stat: Float32Array, count: number, aspect: number): number[] {
  return Array.from({ length: count }, (_, i) => stat[i * STATIC_STRIDE] / (2 * aspect) + 0.5);
}

test("shapes: one side, circle and invert select what they say", () => {
  assert.equal(areaWeight(area({ shape: "all" }), 0.1, 0.9, 1), 1);
  const left = area({ shape: "side", angle: Math.PI, coverage: 0.4, softness: 0.2 });
  assert.ok(areaWeight(left, 0.05, 0.5, 1) > 0.99, "left edge is inside");
  assert.ok(areaWeight(left, 0.95, 0.5, 1) < 0.01, "right edge is outside");
  const top = area({ shape: "side", angle: Math.PI / 2, coverage: 0.3, softness: 0.1 });
  assert.ok(areaWeight(top, 0.5, 0.02, 1) > 0.99 && areaWeight(top, 0.5, 0.9, 1) < 0.01);
  for (const u of [0, 0.5, 1]) {
    assert.equal(areaWeight({ ...left, coverage: 0 }, u, 0.5, 1), 0, "no coverage selects nothing");
    assert.ok(areaWeight({ ...left, coverage: 1 }, u, 0.5, 1) > 0.99, "full coverage selects everything");
    assert.ok(Math.abs(areaWeight({ ...left, invert: true }, u, 0.5, 1) - (1 - areaWeight(left, u, 0.5, 1))) < 1e-9);
  }
  const circle = area({ shape: "circle", x: 0.5, y: 0.5, radius: 0.2, softness: 0.2 });
  assert.equal(areaWeight(circle, 0.5, 0.5, 2), 1);
  assert.equal(areaWeight(circle, 0.95, 0.95, 2), 0);
  // Round on the picture, not on the grid: at aspect 2 the same distance is half as many u units.
  assert.ok(areaWeight(circle, 0.5 + 0.1 / 2, 0.5, 2) > 0.99 && areaWeight(circle, 0.5 + 0.3 / 2, 0.5, 2) < 0.01);
});

test("paint: brush and eraser, compact storage, garbage rejected", () => {
  const grid = new Uint8Array(AREA_GRID * AREA_GRID);
  assert.equal(encodePaint(grid), "", "nothing painted is stored as nothing");
  paintDab(grid, 0.3, 0.3, 0.1, 1.5, false);
  const text = encodePaint(grid);
  assert.equal(text.length, PAINT_CHARS);
  assert.ok(isPaintString(text));
  assert.deepEqual(Array.from(decodePaint(text)), Array.from(grid));
  const painted = area({ shape: "paint", paint: text });
  assert.ok(areaWeight(painted, 0.3, 0.3, 1.5) > 0.95 && areaWeight(painted, 0.8, 0.8, 1.5) === 0);
  paintDab(grid, 0.3, 0.3, 0.15, 1.5, true);
  assert.ok(areaWeight(area({ shape: "paint", paint: encodePaint(grid) }), 0.3, 0.3, 1.5) < 0.05, "the eraser takes it away");
  for (const bad of ["abc", "x".repeat(PAINT_CHARS - 1), "!".repeat(PAINT_CHARS)]) assert.equal(isPaintString(bad), false);
  assert.equal(bakeArea(painted, 1.5, 32).length, 32 * 32);
});

test("saving: a painted area survives a round trip, damaged values are repaired, old projects load unchanged", () => {
  const grid = new Uint8Array(AREA_GRID * AREA_GRID);
  paintDab(grid, 0.6, 0.4, 0.2, 1, false);
  const paint = encodePaint(grid);
  let p = project();
  p = setParamByPath(p, `layer.${p.layers[0].id}.emitter.area.coverage`, 0.7);
  p.layers[0].emitter.area = { ...p.layers[0].emitter.area, shape: "paint", paint };
  p.environment.dispersion = { ...p.environment.dispersion, amount: 0.8, animate: true, style: "gust", gather: true, area: area({ shape: "circle", radius: 0.4 }) };
  const back = parseProject(serializeProject(p));
  assert.equal(back.layers[0].emitter.area.paint, paint, "the paint grid is not cut off like a name");
  assert.deepEqual(back.environment.dispersion, p.environment.dispersion);

  const json = JSON.parse(serializeProject(p));
  json.layers[0].emitter.area = { shape: "star", coverage: 9, paint: "<script>" };
  json.environment.dispersion.style = "explode";
  json.environment.dispersion.cycle = -3;
  const fixed = parseProject(JSON.stringify(json));
  assert.equal(fixed.layers[0].emitter.area.shape, "all");
  assert.equal(fixed.layers[0].emitter.area.coverage, 1);
  assert.equal(fixed.layers[0].emitter.area.paint, "");
  assert.ok(DISPERSE_STYLES.includes(fixed.environment.dispersion.style));
  assert.ok(fixed.environment.dispersion.cycle >= 0.5);

  delete json.layers[0].emitter.area;
  for (const k of ["animate", "style", "gather", "cycle", "wave", "delay", "ramp", "area"]) delete json.environment.dispersion[k];
  const old = parseProject(JSON.stringify(json));
  assert.deepEqual(old.layers[0].emitter.area, defaultArea());
  assert.equal(old.environment.dispersion.animate, false, "a saved still look stays still");
});

test("emitter pool: launch points stay inside the area and their number follows its size", async () => {
  const b = await fullBuffer();
  const on = (patch: Partial<Emitter> = {}): Emitter => ({ ...defaultEmitter(), enabled: true, source: "all", count: 20_000, direction: "radial", ...patch });
  const whole = buildEmitterPool(b, on(), 1)!;
  assert.equal(whole.count, clampEmitterCount(20_000));
  const left = area({ shape: "side", angle: Math.PI, coverage: 0.3, softness: 0 });
  const part = buildEmitterPool(b, on({ area: left }), 1)!;
  assert.ok(Math.max(...launchU(part.stat, part.count, b.aspect)) <= 0.32, "nothing launches outside the area");
  assert.ok(part.count > whole.count * 0.2 && part.count < whole.count * 0.42, `${part.count} for 30% of the picture`);
  // An area on the side the flow does not leave from still gets its fair share.
  const against = buildEmitterPool(b, on({ direction: "angle", angle: 0, facing: 1, area: left }), 1)!;
  assert.ok(against.count > whole.count * 0.2, `${against.count} against the flow`);
  assert.equal(buildEmitterPool(b, on({ area: area({ shape: "paint", paint: "" }) }), 1), null, "nothing painted emits nothing");
  assert.ok(buildEmitterPool(b, on({ area: area({ shape: "paint", paint: "", invert: true }) }), 1));
  assert.notEqual(emitterSourceKey(on()), emitterSourceKey(on({ area: left })), "a new area rebuilds the pool");
  assert.notEqual(areaKey(left), areaKey({ ...left, coverage: 0.5 }));
});

test("animated dispersion: stills are taken after it has built up", () => {
  const d = defaultEnvironment().dispersion;
  assert.equal(dispersionSettleTime({ ...d, amount: 0.8 }), 0, "a still look needs no waiting");
  const live = { ...d, amount: 0.8, animate: true, delay: 1, ramp: 2, cycle: 4 };
  assert.equal(dispersionSettleTime(live), 7);
  const p = project();
  p.environment.dispersion = live;
  assert.equal(projectSettleTime(p), 7);
});

test("presets: the dispersion looks are animated, and a change of look keeps the chosen part of the picture", () => {
  assert.ok(PRESET_CATEGORIES.includes("Dispersion"));
  const moving = BUILTIN_PRESETS.filter((x) => x.category === "Dispersion");
  assert.ok(moving.length >= 5);
  const styles = new Set<string>();
  for (const preset of moving) {
    const d = applyPreset(project(), preset.patch).environment.dispersion;
    assert.ok(d.animate && d.amount > 0.5, preset.id);
    styles.add(d.style);
  }
  assert.deepEqual([...styles].sort(), [...DISPERSE_STYLES].sort());

  const p = project();
  p.layers[0].emitter.area = area({ shape: "circle", x: 0.2, y: 0.3, radius: 0.15 });
  p.environment.dispersion.area = area({ shape: "side", angle: 1, coverage: 0.25 });
  const next = applyPreset(p, moving[0].patch);
  assert.deepEqual(next.layers[0].emitter.area, p.layers[0].emitter.area);
  assert.deepEqual(next.environment.dispersion.area, p.environment.dispersion.area);
  // A saved look carries its own areas.
  const saved = applyPreset(project(), capturePatch(p));
  assert.equal(saved.environment.dispersion.area.coverage, 0.25);
  assert.equal(saved.layers[0].emitter.area.shape, "circle");
});
