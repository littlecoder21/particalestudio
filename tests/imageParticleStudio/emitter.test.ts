import assert from "node:assert/strict";
import test from "node:test";
import { defaultEmitter, defaultProject, makeLayer } from "../../src/imageParticleStudio/core/defaults";
import {
  anyEmitter, COMPASS, EMITTER_MIN_COUNT, emissionCycle, emitterDirection, emitterFullTime, emitterSettleTime, emitterSourceKey, particleLife, projectSettleTime, wrapAngle,
} from "../../src/imageParticleStudio/core/emitter";
import { listAnimatable, layerParam, readParam } from "../../src/imageParticleStudio/core/params";
import { normalizeProject, parseProject, serializeProject } from "../../src/imageParticleStudio/core/project";
import { EMIT_BLENDS, EMIT_DIRECTIONS, EMIT_SOURCES, EMIT_STYLES } from "../../src/imageParticleStudio/core/types";
import type { Emitter, ImageProject } from "../../src/imageParticleStudio/core/types";
import { prepareExportProject } from "../../src/imageParticleStudio/export/payload";
import { buildEmitterPool, buildNormalField, clampEmitterCount } from "../../src/imageParticleStudio/image/EmitterSources";
import { sampleImage } from "../../src/imageParticleStudio/image/ImageSampler";
import type { RGBAImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import { defaultDepth, defaultSampling } from "../../src/imageParticleStudio/core/defaults";
import { STATIC_STRIDE } from "../../src/imageParticleStudio/core/ParticleBuffer";
import type { ParticleBuffer } from "../../src/imageParticleStudio/core/ParticleBuffer";
import { applyPreset, capturePatch } from "../../src/imageParticleStudio/presets/applyPreset";
import { BUILTIN_PRESETS } from "../../src/imageParticleStudio/presets/builtin";
import { createEmitterPack, EMIT_UNIFORM_VEC4, packEmitter } from "../../src/imageParticleStudio/rendering/uniformPacking";
import { addLayerWithAsset, setParamByPath } from "../../src/imageParticleStudio/state/operations";
import { emitterControls } from "../../src/imageParticleStudio/ui/emitterControls";

const on = (patch: Partial<Emitter> = {}): Emitter => ({ ...defaultEmitter(), enabled: true, ...patch });

/** A transparent picture with one bright disc: the subject outline is the disc boundary. */
function disc(): RGBAImage {
  const w = 96, h = 96;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    const inside = (x - 48) ** 2 + (y - 48) ** 2 < 30 ** 2;
    const bright = x < 48; // left half bright, right half dark
    data[o] = bright ? 240 : 40; data[o + 1] = bright ? 200 : 60; data[o + 2] = bright ? 120 : 90; data[o + 3] = inside ? 255 : 0;
  }
  return { width: w, height: h, data };
}

async function discBuffer(count = 6000): Promise<ParticleBuffer> {
  const r = await sampleImage({
    image: disc(),
    sampling: { ...defaultSampling(), count, resolution: 96, background: { mode: "alpha" as const, threshold: 0.12, feather: 0 } },
    depth: { ...defaultDepth(), method: "none" as never },
  });
  return r.buffer;
}

const asset = () => ({ id: "a1", name: "x", kind: "image" as const, width: 8, height: 8, dataUrl: "data:image/png;base64,AA==" });

test("defaults: the emitter is off, so nothing in an existing project changes", () => {
  assert.equal(defaultEmitter().enabled, false);
  const layer = makeLayer("L", ["a"]);
  assert.equal(layer.emitter.enabled, false);
  assert.equal(defaultProject("2d").environment.dispersion.amount, 0, "a new project starts with a clean image, no static dust");
  assert.equal(anyEmitter(addLayerWithAsset(defaultProject("2d"), asset())), false);
});

test("projects saved before the emitter existed load with a default, disabled emitter", () => {
  const p = addLayerWithAsset(defaultProject("2d"), asset());
  const old = JSON.parse(serializeProject(p));
  delete old.layers[0].emitter;
  const loaded = parseProject(JSON.stringify(old));
  assert.deepEqual(loaded.layers[0].emitter, defaultEmitter());
  // and a damaged emitter is repaired, not trusted
  old.layers[0].emitter = { enabled: true, style: "nope", direction: 7, count: -5, reach: "far", wind: [1, "x"], tint: "red", angle: 99, life: 1e9 };
  const fixed = parseProject(JSON.stringify(old)).layers[0].emitter;
  assert.ok(EMIT_STYLES.includes(fixed.style) && EMIT_DIRECTIONS.includes(fixed.direction));
  assert.equal(fixed.count, 500);
  assert.equal(fixed.reach, defaultEmitter().reach);
  assert.equal(fixed.wind.length, 3);
  assert.ok(/^#[0-9a-f]{6}$/i.test(fixed.tint));
  assert.ok(Math.abs(fixed.angle) <= 6.2832 && fixed.life <= 20);
  assert.equal(fixed.enabled, true);
});

test("registry: every emitter control is a layer parameter with sane ranges; timing / source ones are not animatable", () => {
  const e = defaultEmitter();
  const numeric: string[] = [];
  for (const [k, v] of Object.entries(e)) {
    if (typeof v === "number") numeric.push(`emitter.${k}`);
    if (k === "wind") for (let i = 0; i < 3; i++) numeric.push(`emitter.wind.${i}`);
  }
  for (const path of numeric) {
    const def = layerParam(path);
    assert.ok(def, `${path} is registered`);
    assert.ok(def.min < def.max);
    const v = path.startsWith("emitter.wind.") ? e.wind[Number(path.slice(-1))] : (e as unknown as Record<string, number>)[path.slice(8)];
    assert.ok(v >= def.min && v <= def.max, `${path} default ${v} inside ${def.min}..${def.max}`);
  }
  const p = addLayerWithAsset(defaultProject("2d"), asset());
  const lid = p.layers[0].id;
  const animatable = new Set(listAnimatable(p).map((d) => d.full));
  for (const staticPath of ["emitter.life", "emitter.lifeVariation", "emitter.period", "emitter.wave", "emitter.delay", "emitter.ramp", "emitter.count", "emitter.facing"]) {
    assert.ok(layerParam(staticPath)?.static, `${staticPath} is static`);
    assert.ok(!animatable.has(`layer.${lid}.${staticPath}`), `${staticPath} must not be offered to the timeline`);
  }
  for (const live of ["emitter.intensity", "emitter.reach", "emitter.angle", "emitter.spread", "emitter.opacity", "emitter.size", "emitter.wind.0", "emitter.gravity"]) {
    assert.ok(animatable.has(`layer.${lid}.${live}`), `${live} can be animated`);
  }
  const next = setParamByPath(p, `layer.${lid}.emitter.reach`, 2.5);
  assert.equal(readParam(next, `layer.${lid}.emitter.reach`), 2.5);
});

test("timing helpers: life variation, cycle, settle and full-build times", () => {
  const e = on({ life: 4, lifeVariation: 0.5, delay: 1, ramp: 2, period: 6, style: "stream" });
  assert.ok(Math.abs(particleLife(e, 0) - 4 * 0.7) < 1e-9 && Math.abs(particleLife(e, 1) - 4 * 1.3) < 1e-9);
  assert.equal(emissionCycle(e, 3), 3, "a stream respawns the moment a particle dies");
  assert.equal(emissionCycle({ ...e, style: "burst" }, 3), 6);
  assert.equal(emissionCycle({ ...e, style: "burst", period: 1 }, 3), 3, "a cycle is never shorter than the life");
  assert.ok(Math.abs(emitterSettleTime(e) - (1 + 2 + 5.2)) < 1e-9);
  assert.equal(emitterSettleTime(on({ prewarm: true })), 0);
  assert.equal(emitterSettleTime(defaultEmitter()), 0, "no emitter, nothing to wait for");
  assert.ok(emitterFullTime(e) >= e.delay + e.ramp);
  const p = addLayerWithAsset(defaultProject("2d"), asset());
  assert.equal(projectSettleTime(p), 0);
  p.layers[0].emitter = e;
  assert.ok(projectSettleTime(p) > 3);
  p.layers[0].visible = false;
  assert.equal(projectSettleTime(p), 0, "hidden layers do not delay stills");
});

test("direction maths: angle 0 is right, 90° up, 180° left; elevation only counts in 3D", () => {
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  assert.ok(near(emitterDirection({ angle: 0, elevation: 0.7 }, false), [1, 0, 0]));
  assert.ok(near(emitterDirection({ angle: Math.PI / 2, elevation: 0 }, true), [0, 1, 0]));
  assert.ok(near(emitterDirection({ angle: Math.PI, elevation: 0 }, false), [-1, 0, 0]));
  const tilted = emitterDirection({ angle: 0, elevation: Math.PI / 2 }, true);
  assert.ok(Math.abs(tilted[2] - 1) < 1e-9 && Math.abs(tilted[0]) < 1e-9);
  assert.ok(Math.abs(wrapAngle(-Math.PI / 2) - (3 * Math.PI) / 2) < 1e-9 && wrapAngle(7) < 2 * Math.PI);
  assert.equal(Object.keys(COMPASS).length, 8);
});

test("controls shown follow the emitter state (no control that cannot matter)", () => {
  const stream = emitterControls(on({ style: "stream", direction: "angle" }), false);
  for (const k of ["period", "wave", "elevation", "wind.2", "tint", "turbulenceScale"].filter((k) => k !== "turbulenceScale")) assert.ok(!stream.has(k), k);
  assert.ok(stream.has("angle") && stream.has("facing") && stream.has("delay") && stream.has("ramp") && stream.has("turbulenceScale"));
  const burst = emitterControls(on({ style: "burst", direction: "radial" }), false);
  assert.ok(burst.has("period") && !burst.has("wave") && !burst.has("angle") && !burst.has("facing"));
  const sweep = emitterControls(on({ style: "sweep", direction: "edges" }), false);
  assert.ok(sweep.has("wave") && sweep.has("angle") && !sweep.has("facing"), "the sweep front still needs its angle");
  assert.ok(emitterControls(on({ style: "ripple" }), false).has("wave"));
  assert.ok(!emitterControls(on({ prewarm: true }), false).has("delay") && !emitterControls(on({ prewarm: true }), false).has("ramp"));
  assert.ok(emitterControls(on({ direction: "angle" }), true).has("elevation") && emitterControls(on({ direction: "angle" }), true).has("wind.2"));
  assert.ok(!emitterControls(on({ direction: "radial" }), true).has("elevation"));
  assert.ok(emitterControls(on({ tintAmount: 0.5 }), false).has("tint"));
  assert.ok(!emitterControls(on({ turbulence: 0 }), false).has("turbulenceScale"));
});

test("pool: deterministic, sized as asked, mostly from the subject's edge, fair prefixes", async () => {
  const buf = await discBuffer();
  const e = on({ count: 4000, source: "edge", direction: "radial" });
  const a = buildEmitterPool(buf, e, 7)!, b = buildEmitterPool(buf, e, 7)!, c = buildEmitterPool(buf, e, 8)!;
  assert.equal(a.count, 4000);
  assert.equal(a.stat.length, 4000 * STATIC_STRIDE);
  assert.deepEqual(a.stat, b.stat, "same inputs give the same pool");
  assert.notDeepEqual(a.stat, c.stat, "the seed changes it");
  assert.ok(a.stat.every(Number.isFinite) && a.extra.every(Number.isFinite));
  let meanEdgePool = 0, meanEdgeAll = 0;
  for (let i = 0; i < a.count; i++) meanEdgePool += a.stat[i * STATIC_STRIDE + 7];
  for (let i = 0; i < buf.count; i++) meanEdgeAll += buf.edge[i];
  assert.ok(meanEdgePool / a.count > (meanEdgeAll / buf.count) * 1.8, "edge source favours edge particles");
  const all = buildEmitterPool(buf, on({ count: 4000, source: "all" }), 7)!;
  let meanEdgeUniform = 0;
  for (let i = 0; i < all.count; i++) meanEdgeUniform += all.stat[i * STATIC_STRIDE + 7];
  assert.ok(Math.abs(meanEdgeUniform / all.count - meanEdgeAll / buf.count) < 0.06, "'everywhere' is a uniform sample");
  // Level of detail draws a prefix, so a prefix has to be a fair sample too.
  const mean = (p: typeof all, n: number, k: number) => { let s = 0; for (let i = 0; i < n; i++) s += p.stat[i * STATIC_STRIDE + k]; return s / n; };
  assert.ok(Math.abs(mean(all, 1000, 0) - mean(all, 4000, 0)) < 0.08 && Math.abs(mean(all, 1000, 1) - mean(all, 4000, 1)) < 0.08);
  // The emitted points have their own random numbers (duplicates of one source must not fly in lock-step).
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) seen.add(all.stat[i * STATIC_STRIDE + 4]);
  assert.ok(seen.size > 190);
});

test("pool: bright / dark sources and the facing side pick the right particles", async () => {
  const buf = await discBuffer();
  const meanX = (p: { stat: Float32Array; count: number }) => { let s = 0; for (let i = 0; i < p.count; i++) s += p.stat[i * STATIC_STRIDE]; return s / p.count; };
  const bright = buildEmitterPool(buf, on({ count: 3000, source: "bright" }), 1)!;
  const dark = buildEmitterPool(buf, on({ count: 3000, source: "dark" }), 1)!;
  assert.ok(meanX(bright) < -0.1 && meanX(dark) > 0.1, `bright is the left half (${meanX(bright).toFixed(2)}), dark the right (${meanX(dark).toFixed(2)})`);
  const left = buildEmitterPool(buf, on({ count: 3000, source: "edge", direction: "angle", angle: Math.PI, facing: 1 }), 1)!;
  const right = buildEmitterPool(buf, on({ count: 3000, source: "edge", direction: "angle", angle: 0, facing: 1 }), 1)!;
  const none = buildEmitterPool(buf, on({ count: 3000, source: "edge", direction: "angle", angle: Math.PI, facing: 0 }), 1)!;
  assert.ok(meanX(left) < meanX(none) - 0.15 && meanX(right) > meanX(none) + 0.15, "facing moves the launch points to the side the flow leaves from");
  assert.ok(Math.abs(meanX(none)) < 0.12, "without facing the edge is used all the way round");
  const radial = buildEmitterPool(buf, on({ count: 3000, source: "edge", direction: "radial", angle: Math.PI, facing: 1 }), 1)!;
  assert.deepEqual(radial.stat, buildEmitterPool(buf, on({ count: 3000, source: "edge", direction: "radial", angle: 0, facing: 0 }), 1)!.stat, "facing is ignored unless the direction is an angle");
});

test("normals: the outline normals of a disc point away from its centre", async () => {
  const buf = await discBuffer(9000);
  const field = buildNormalField(buf);
  const out: [number, number] = [0, 0];
  let n = 0, dotSum = 0;
  for (let i = 0; i < buf.count; i++) {
    if (buf.edge[i] < 0.5) continue;
    field.at(buf.x[i], buf.y[i], out);
    const rl = Math.hypot(buf.x[i] - field.cx, buf.y[i] - field.cy) || 1;
    dotSum += (out[0] * (buf.x[i] - field.cx) + out[1] * (buf.y[i] - field.cy)) / rl;
    assert.ok(Math.abs(Math.hypot(out[0], out[1]) - 1) < 1e-4, "unit length");
    n++;
  }
  assert.ok(n > 200);
  assert.ok(dotSum / n > 0.9, `mean cosine to the radial direction ${(dotSum / n).toFixed(2)}`);
});

test("pool: empty or fully transparent sources do not crash", async () => {
  const buf = await discBuffer(500);
  assert.equal(buildEmitterPool({ ...buf, count: 0 }, on(), 1), null);
  const transparent: ParticleBuffer = { ...buf, color: new Uint8Array(buf.color.length) };
  assert.equal(buildEmitterPool(transparent, on(), 1), null);
  assert.equal(clampEmitterCount(3), EMITTER_MIN_COUNT);
  assert.equal(clampEmitterCount(1e9), 400_000);
});

test("source key only changes with settings that change which particles launch", () => {
  const base = on({ direction: "angle", facing: 0.6, angle: 3 });
  const key = emitterSourceKey(base);
  for (const patch of [{ reach: 3 }, { size: 3 }, { wind: [1, 0, 0] as [number, number, number] }, { life: 9 }, { spread: 1 }, { tint: "#ff0000" }, { style: "burst" as const }]) {
    assert.equal(emitterSourceKey({ ...base, ...patch }), key, JSON.stringify(patch));
  }
  for (const patch of [{ count: 1000 }, { source: "all" as const }, { facing: 0.2 }, { angle: 1 }]) {
    assert.notEqual(emitterSourceKey({ ...base, ...patch }), key, JSON.stringify(patch));
  }
  assert.equal(emitterSourceKey({ ...base, direction: "radial", angle: 1 }), emitterSourceKey({ ...base, direction: "radial", angle: 2 }), "angle only matters when it picks the launch side");
});

test("packEmitter: layout the shader reads", () => {
  const out = createEmitterPack();
  assert.equal(out.length, EMIT_UNIFORM_VEC4 * 4);
  const e = on({ style: "ripple", direction: "edges", angle: Math.PI, life: 2.5, wave: 0.4, delay: 1.5, ramp: 3, prewarm: false, reverse: true, wind: [0.1, 0.2, 0.3], tint: "#ff8000", tintAmount: 0.5, intensity: 0.8, spread: 9 });
  packEmitter(e, { is3d: false, formation: 1, seed: 1234 }, out);
  const v = (i: number, j: number) => out[i * 4 + j];
  assert.equal(v(0, 0), EMIT_STYLES.indexOf("ripple"));
  assert.ok(Math.abs(v(0, 1) - 2.5) < 1e-6);
  assert.ok(Math.abs(v(1, 0) - 0.4) < 1e-6); assert.ok(Math.abs(v(1, 1) - 1.5) < 1e-6); assert.ok(Math.abs(v(1, 2) - 3) < 1e-6); assert.equal(v(1, 3), 0);
  assert.ok(Math.abs(v(2, 0) - 0.8) < 1e-6);
  assert.equal(v(2, 2), EMIT_DIRECTIONS.indexOf("edges")); assert.equal(v(2, 3), 1);
  assert.ok(Math.abs(v(3, 0) + 1) < 1e-6 && Math.abs(v(3, 1)) < 1e-6 && v(3, 2) === 0);
  assert.ok(Math.abs(v(3, 3) - Math.PI) < 1e-6, "spread is clamped to 180°");
  assert.ok(Math.abs(v(5, 0) - 0.1) < 1e-6 && v(5, 2) === 0, "wind Z is ignored in 2D");
  assert.ok(Math.abs(v(9, 0) - 1) < 1e-6 && Math.abs(v(9, 1) - 128 / 255) < 1e-2 && Math.abs(v(9, 3) - 0.5) < 1e-6);
  assert.equal(v(10, 1), 0);
  packEmitter({ ...e, direction: "angle", angle: 0, elevation: 0.5 }, { is3d: true, formation: 1, seed: 1 }, out);
  assert.ok(Math.abs(v(3, 2) - Math.sin(0.5)) < 1e-6 && Math.abs(v(5, 2) - 0.3) < 1e-6 && v(10, 1) === 1);
  // The emission waits for the image to form.
  packEmitter(e, { is3d: false, formation: 0, seed: 1 }, out);
  assert.equal(v(2, 0), 0);
  packEmitter(e, { is3d: false, formation: 0.75, seed: 1 }, out);
  assert.ok(v(2, 0) > 0.1 && v(2, 0) < 0.8);
  for (const s of EMIT_BLENDS.concat() as string[]) assert.ok(s);
  assert.ok(EMIT_SOURCES.length === 4);
});

test("presets: Emission presets come first, switch the emitter on and keep the image clean of static dust; all others leave it off", () => {
  assert.equal(BUILTIN_PRESETS[0].category, "Emission", "the demo project boots with an emission preset");
  const emission = BUILTIN_PRESETS.filter((p) => p.category === "Emission");
  assert.ok(emission.length >= 12);
  const styles = new Set<string>(), directions = new Set<string>();
  for (const preset of BUILTIN_PRESETS) {
    const p = addLayerWithAsset(defaultProject("2d"), asset());
    const out = applyPreset(p, preset.patch);
    const e = out.layers[0].emitter;
    if (preset.category === "Emission") {
      assert.equal(e.enabled, true, preset.id);
      assert.equal(out.environment.dispersion.amount, 0, `${preset.id}: the image itself is clean`);
      styles.add(e.style); directions.add(e.direction);
      assert.ok(e.count >= 10_000 && e.count <= 150_000, `${preset.id}: pool ${e.count}`);
      assert.ok(e.fadeOut >= 0.3, `${preset.id}: particles must vanish at the end of their life`);
      assert.ok(e.sizeEnd <= 0.5 * Math.max(e.sizeStart, 1) || e.sizeEnd < e.size * 2 || e.opacity < 0.5, preset.id);
      assert.ok(emitterSettleTime(e) < 12, `${preset.id}: the stream builds up within ${emitterSettleTime(e).toFixed(1)} s`);
    } else {
      assert.equal(e.enabled, false, `${preset.id} does not use the emitter`);
    }
  }
  for (const s of EMIT_STYLES) assert.ok(styles.has(s), `an Emission preset uses the ${s} style`);
  for (const d of EMIT_DIRECTIONS) assert.ok(directions.has(d), `an Emission preset uses ${d} direction`);
  assert.ok(emission.some((p) => p.patch.emitter?.reverse), "an absorbing preset exists");
  assert.ok(emission.some((p) => p.patch.mode === "3d"), "a 3D emission preset exists");
});

test("presets: applying another preset switches the emitter off again; user presets capture the emitter", () => {
  let p = addLayerWithAsset(defaultProject("2d"), asset());
  p = applyPreset(p, BUILTIN_PRESETS[0].patch);
  assert.equal(p.layers[0].emitter.enabled, true);
  const patch = capturePatch(p);
  assert.equal(patch.emitter?.enabled, true);
  const q = applyPreset(addLayerWithAsset(defaultProject("2d"), asset()), patch);
  assert.deepEqual(q.layers[0].emitter, p.layers[0].emitter, "a saved preset restores the emitter exactly");
  const plain = BUILTIN_PRESETS.find((x) => x.category !== "Emission")!;
  assert.equal(applyPreset(p, plain.patch).layers[0].emitter.enabled, false);
  const reparsed = normalizeProject(JSON.parse(JSON.stringify(p)) as ImageProject);
  assert.deepEqual(reparsed.layers[0].emitter, p.layers[0].emitter);
});

test("export: the emitted stream is thinned with the particle count; the input project is left alone", () => {
  let p: ImageProject = addLayerWithAsset(defaultProject("2d"), asset());
  p = applyPreset(p, BUILTIN_PRESETS[0].patch);
  p.layers[0].emitter.count = 100_000;
  const before = JSON.stringify(p);
  const out = prepareExportProject(p, { title: "T", countScale: 0.25, quality: "balanced", autoplay: "on", interactive: true, transparent: false });
  assert.equal(JSON.stringify(p), before);
  assert.equal(out.layers[0].emitter.count, 25_000);
  assert.equal(out.layers[0].emitter.enabled, true);
  p.layers[0].emitter.count = 6000; // the lowest export scale (5 %) would leave 300: the floor keeps a visible stream
  const tiny = prepareExportProject(p, { title: "T", countScale: 0.001, quality: "balanced", autoplay: "on", interactive: true, transparent: false });
  assert.equal(tiny.layers[0].emitter.count, EMITTER_MIN_COUNT);
});
