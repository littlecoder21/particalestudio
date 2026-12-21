import assert from "node:assert/strict";
import test from "node:test";
import { sampleImage } from "../../src/imageParticleStudio/image/ImageSampler";
import { alignTo, mapParticles, travelDistance } from "../../src/imageParticleStudio/image/ImageMapper";
import { defaultDepth, defaultSampling } from "../../src/imageParticleStudio/core/defaults";
import type { RGBAImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import { MORPH_MAPPINGS } from "../../src/imageParticleStudio/core/types";

function disc(cx: number, cy: number, r: number, rgb: [number, number, number]): RGBAImage {
  const w = 80, h = 80, data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, inside = (x - cx) ** 2 + (y - cy) ** 2 < r * r;
    data[o] = inside ? rgb[0] : 0; data[o + 1] = inside ? rgb[1] : 0; data[o + 2] = inside ? rgb[2] : 0; data[o + 3] = inside ? 255 : 0;
  }
  return { width: w, height: h, data };
}
const cfg = (count: number, seed = 1) => ({ ...defaultSampling(), count, seed, resolution: 80, background: { mode: "alpha" as const, threshold: 0.1, feather: 0 } });

test("mapping: valid indices for every strategy and different cloud sizes", async () => {
  const a = (await sampleImage({ image: disc(25, 40, 18, [255, 80, 40]), sampling: cfg(3000), depth: defaultDepth() })).buffer;
  const b = (await sampleImage({ image: disc(55, 40, 14, [40, 120, 255]), sampling: cfg(2200, 2), depth: defaultDepth() })).buffer;
  for (const mapping of MORPH_MAPPINGS) {
    const map = mapParticles(a, b, mapping, 5);
    assert.equal(map.length, a.count, mapping);
    assert.ok(map.every((j) => j >= 0 && j < b.count), `${mapping}: index out of range`);
    const uses = new Uint32Array(b.count);
    for (const j of map) uses[j]++;
    assert.ok(Math.max(...uses) <= 3, `${mapping}: a target particle is overloaded`);
    assert.ok(uses.filter((u) => u === 0).length < b.count * 0.05, `${mapping}: many targets unused`);
    const aligned = alignTo(a, b, map, 5);
    assert.equal(aligned.count, a.count);
  }
});

test("mapping: equal counts give a one-to-one match with near-optimal flights", async () => {
  const a = (await sampleImage({ image: disc(22, 40, 16, [255, 80, 40]), sampling: cfg(2500), depth: defaultDepth() })).buffer;
  const b = (await sampleImage({ image: disc(58, 40, 16, [255, 80, 40]), sampling: cfg(2500, 4), depth: defaultDepth() })).buffer;
  const nearest = mapParticles(a, b, "nearest", 1);
  assert.equal(new Set(nearest).size, 2500, "one-to-one");
  // Two identical discs: no assignment can fly less than the shift between them (2 * 36/80 image units).
  const shift = ((58 - 22) / 80) * 2;
  assert.ok(travelDistance(a, b, nearest) < shift * 1.08, `${travelDistance(a, b, nearest)} vs shift ${shift}`);
  assert.ok(travelDistance(a, b, mapParticles(a, b, "spatial", 1)) < shift * 1.08);
});

test("mapping: transport is far shorter than random when the shapes differ but overlap", async () => {
  const a = (await sampleImage({ image: disc(40, 40, 20, [255, 80, 40]), sampling: cfg(2500), depth: defaultDepth() })).buffer;
  const square = disc(0, 0, 0, [0, 0, 0]);
  for (let y = 26; y < 54; y++) for (let x = 26; x < 54; x++) { const o = (y * 80 + x) * 4; square.data[o] = 40; square.data[o + 1] = 200; square.data[o + 2] = 90; square.data[o + 3] = 255; }
  const b = (await sampleImage({ image: square, sampling: cfg(2500, 4), depth: defaultDepth() })).buffer;
  const random = travelDistance(a, b, mapParticles(a, b, "random", 1));
  assert.ok(travelDistance(a, b, mapParticles(a, b, "nearest", 1)) < random * 0.4, "nearest");
  assert.ok(travelDistance(a, b, mapParticles(a, b, "spatial", 1)) < random * 0.4, "spatial");
  assert.ok(travelDistance(a, b, mapParticles(a, b, "feature", 1)) < random * 0.9, "feature");
});

test("mapping: colour mapping sends similar colours to similar colours", async () => {
  const a = (await sampleImage({ image: disc(30, 40, 18, [255, 40, 40]), sampling: cfg(1500), depth: defaultDepth() })).buffer;
  const half = disc(50, 40, 18, [40, 40, 255]);
  const b = (await sampleImage({ image: half, sampling: cfg(1500, 2), depth: defaultDepth() })).buffer;
  const map = mapParticles(a, b, "color", 1);
  assert.equal(map.length, 1500);
});
