import assert from "node:assert/strict";
import test from "node:test";
import { analyzeImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import type { RGBAImage } from "../../src/imageParticleStudio/image/ImageAnalyzer";
import { buildDensity, placePoints, placePoisson, splitCount } from "../../src/imageParticleStudio/image/SamplingAlgorithms";
import { sampleImage } from "../../src/imageParticleStudio/image/ImageSampler";
import { defaultDepth, defaultSampling } from "../../src/imageParticleStudio/core/defaults";
import { digestBuffer } from "../../src/imageParticleStudio/core/ParticleBuffer";
import { Rng } from "../../src/studio3d/math";

/** A 96×64 test picture: dark background, bright disc on the left, a sharp-edged square on the right. */
function picture(alphaOutside = 255): RGBAImage {
  const w = 96, h = 64;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const inDisc = (x - 28) ** 2 + (y - 32) ** 2 < 15 ** 2;
      const inSquare = x >= 60 && x < 84 && y >= 20 && y < 44;
      const [r, g, b] = inDisc ? [230, 90, 60] : inSquare ? [60, 140, 230] : [24, 24, 28];
      data[o] = r; data[o + 1] = g; data[o + 2] = b;
      data[o + 3] = inDisc || inSquare ? 255 : alphaOutside;
    }
  }
  return { width: w, height: h, data };
}

const cfg = (patch: Partial<ReturnType<typeof defaultSampling>> = {}) => ({ ...defaultSampling(), count: 4000, resolution: 96, background: { mode: "none" as const, threshold: 0.12, feather: 0 }, ...patch });

test("analysis: maps are in range, edges sit on the shapes, regions are assigned", () => {
  const maps = analyzeImage(picture(), cfg());
  for (const m of [maps.luma, maps.edge, maps.detail, maps.chroma, maps.subject]) {
    assert.ok(m.every((v) => v >= 0 && v <= 1 && Number.isFinite(v)));
  }
  const at = (x: number, y: number) => y * maps.width + x;
  assert.ok(maps.edge[at(28 + 15, 32)] > 0.4, "edge on the disc boundary");
  assert.ok(maps.edge[at(8, 8)] < 0.05, "flat background has no edge");
  assert.ok(new Set(maps.region).size >= 3, "several colour regions");
});

test("analysis: alpha mask removes transparent pixels and distance grows inwards", () => {
  const maps = analyzeImage(picture(0), cfg({ background: { mode: "alpha", threshold: 0.1, feather: 0 } }));
  assert.equal(maps.subject[8 * maps.width + 8], 0);
  assert.equal(maps.subject[32 * maps.width + 28], 1);
  const centre = maps.dist[32 * maps.width + 28], near = maps.dist[32 * maps.width + 28 + 13];
  assert.ok(centre > near && near > 0);
});

test("analysis: border flood-fill removes a plain background but keeps the subject", () => {
  const maps = analyzeImage(picture(), cfg({ background: { mode: "border", threshold: 0.2, feather: 0 } }));
  assert.equal(maps.subject[5 * maps.width + 5], 0);
  assert.equal(maps.subject[32 * maps.width + 28], 1);
  assert.equal(maps.subject[30 * maps.width + 70], 1);
});

test("splitCount always adds up and follows the weights", () => {
  assert.deepEqual(splitCount(10, [1, 1]), [5, 5]);
  assert.equal(splitCount(1001, [0.2, 0.5, 0.3]).reduce((a, b) => a + b, 0), 1001);
  assert.deepEqual(splitCount(7, [0, 0, 0]), [7, 0, 0]);
  assert.deepEqual(splitCount(9, [0, 3, 0, 1]).slice(0, 1), [0]);
});

for (const placement of ["uniform", "random", "poisson", "organic"] as const) {
  test(`placement ${placement}: exact count, inside the frame, only on the subject`, () => {
    const maps = analyzeImage(picture(0), cfg({ background: { mode: "alpha", threshold: 0.1, feather: 0 } }));
    const c = cfg({ count: 3000, placement: { uniform: 0, random: 0, poisson: 0, organic: 0, [placement]: 1 } as never, background: { mode: "alpha", threshold: 0.1, feather: 0 } });
    const field = buildDensity(maps, c);
    const { points } = placePoints(field, 3000, c);
    assert.equal(points.n, 3000);
    let outside = 0;
    for (let i = 0; i < points.n; i++) {
      assert.ok(points.px[i] >= 0 && points.px[i] < 96 && points.py[i] >= 0 && points.py[i] < 64);
      if (maps.subject[Math.floor(points.py[i]) * 96 + Math.floor(points.px[i])] === 0) outside++;
    }
    // Organic jitter may spill a little over the boundary; the others must not.
    assert.ok(outside <= (placement === "organic" ? 3000 * 0.08 : 0), `${outside} points off the subject`);
  });
}

test("importance: edge weighting concentrates particles on edges, brightness on bright areas", () => {
  const maps = analyzeImage(picture(), cfg());
  const share = (mask: (x: number, y: number) => boolean, c: ReturnType<typeof cfg>) => {
    const field = buildDensity(maps, c);
    const { points } = placePoints(field, 6000, c);
    let inside = 0;
    for (let i = 0; i < points.n; i++) if (mask(points.px[i], points.py[i])) inside++;
    return inside / points.n;
  };
  const nearEdge = (x: number, y: number) => Math.abs(Math.hypot(x - 28, y - 32) - 15) < 2;
  const flat = cfg({ placement: { uniform: 0, random: 1, poisson: 0, organic: 0 }, importance: { base: 1, adaptive: 0, edge: 0, brightness: 0, color: 0, detail: 0 } });
  const edgy = cfg({ placement: { uniform: 0, random: 1, poisson: 0, organic: 0 }, importance: { base: 0.05, adaptive: 0, edge: 1, brightness: 0, color: 0, detail: 0 } });
  assert.ok(share(nearEdge, edgy) > share(nearEdge, flat) * 2, "edge-aware sampling favours the contour");
  const inDisc = (x: number, y: number) => Math.hypot(x - 28, y - 32) < 15;
  const bright = cfg({ placement: { uniform: 0, random: 1, poisson: 0, organic: 0 }, importance: { base: 0.02, adaptive: 0, edge: 0, brightness: 1, color: 0, detail: 0 } });
  assert.ok(share(inDisc, bright) > share(inDisc, flat) * 1.4, "brightness weighting favours the bright disc");
});

test("poisson: neighbours stay farther apart than random placement allows", () => {
  const maps = analyzeImage(picture(), cfg());
  const c = cfg({ importance: { base: 1, adaptive: 0, edge: 0, brightness: 0, color: 0, detail: 0 } });
  const field = buildDensity(maps, c);
  const minNeighbour = (p: { px: Float32Array; py: Float32Array; n: number }) => {
    let total = 0;
    const sample = 300;
    for (let i = 0; i < sample; i++) {
      let best = Infinity;
      for (let j = 0; j < p.n; j++) if (j !== i) best = Math.min(best, (p.px[i] - p.px[j]) ** 2 + (p.py[i] - p.py[j]) ** 2);
      total += Math.sqrt(best);
    }
    return total / sample;
  };
  const poisson = placePoisson(field, 1500, new Rng(3), 1);
  const random = { px: new Float32Array(1500), py: new Float32Array(1500), n: 1500 };
  const rng = new Rng(3);
  for (let i = 0; i < 1500; i++) { random.px[i] = rng.next() * 96; random.py[i] = rng.next() * 64; }
  assert.ok(minNeighbour(poisson) > minNeighbour(random) * 1.35);
});

test("sampler: deterministic, complete buffers, depth and group data present", async () => {
  const input = { image: picture(), sampling: cfg({ count: 5000 }), depth: { ...defaultDepth(), method: "volume" as const } };
  const a = await sampleImage(input);
  const b = await sampleImage(input);
  assert.equal(digestBuffer(a.buffer), digestBuffer(b.buffer));
  const buf = a.buffer;
  assert.equal(buf.count, 5000);
  assert.ok(Math.abs(buf.aspect - 1.5) < 1e-6);
  for (let i = 0; i < buf.count; i++) {
    assert.ok(Math.abs(buf.x[i]) <= 1.5 + 1e-4 && Math.abs(buf.y[i]) <= 1 + 1e-4);
    assert.ok(buf.depth[i] >= 0 && buf.depth[i] <= 1 && Number.isFinite(buf.nx[i]) && Number.isFinite(buf.ny[i]));
    assert.ok(buf.size[i] > 0 && buf.edge[i] >= 0 && buf.edge[i] <= 1);
  }
  assert.ok(new Set(Array.from(buf.group.subarray(0, buf.count))).size >= 3);
  const c = await sampleImage({ ...input, sampling: { ...input.sampling, seed: 99 } });
  assert.notEqual(digestBuffer(a.buffer), digestBuffer(c.buffer), "a different seed changes the cloud");
});

test("sampler: any prefix of a Poisson cloud still covers the image evenly (adaptive quality relies on it)", async () => {
  const c = cfg({ count: 6000, placement: { uniform: 0, random: 0, poisson: 1, organic: 0 }, importance: { base: 1, adaptive: 0, edge: 0, brightness: 0, color: 0, detail: 0 } });
  const { buffer } = await sampleImage({ image: picture(), sampling: c, depth: defaultDepth() });
  const grid = new Uint16Array(8 * 6);
  for (let i = 0; i < 1500; i++) grid[Math.min(5, Math.floor(buffer.v[i] * 6)) * 8 + Math.min(7, Math.floor(buffer.u[i] * 8))]++;
  const mean = 1500 / 48;
  assert.ok(Array.from(grid).every((n) => n > mean * 0.5 && n < mean * 1.6), `uneven prefix: ${Array.from(grid).join(",")}`);
});

test("sampler: colour preservation 0 gives grey particles, 1 keeps the source colour", async () => {
  const grey = await sampleImage({ image: picture(), sampling: cfg({ colorPreservation: 0 }), depth: defaultDepth() });
  const full = await sampleImage({ image: picture(), sampling: cfg({ colorPreservation: 1 }), depth: defaultDepth() });
  const spread = (b: typeof grey.buffer) => { let s = 0; for (let i = 0; i < b.count; i++) s += Math.abs(b.color[i * 4] - b.color[i * 4 + 2]); return s / b.count; };
  assert.ok(spread(grey.buffer) < 2);
  assert.ok(spread(full.buffer) > 20);
});

test("sampler: 250k particles complete in a few seconds", async () => {
  const started = Date.now();
  const big = await sampleImage({ image: picture(), sampling: cfg({ count: 250_000 }), depth: defaultDepth() });
  assert.equal(big.buffer.count, 250_000);
  assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
});
