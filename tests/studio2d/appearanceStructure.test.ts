import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { createAppearanceRuntime } from "../../src/studio2d/appearance";
import { defaultAppearance, normalizeAppearance, patchAppearance } from "../../src/studio2d/appearanceTypes";
import type { AppearancePatch } from "../../src/studio2d/appearanceTypes";
import { structurePresets } from "../../src/studio2d/appearanceStructurePresets";

/* ---- a recording Canvas2D stub (no pixels, only call counts) ---- */
interface Counts { drawImage: number; fillRect: number; stroke: number; lineTo: number; setTransform: number }

function makeStubContext(counts: Counts) {
  const gradient = { addColorStop() { /* noop */ } };
  const ctx: Record<string, unknown> = {
    globalAlpha: 1, globalCompositeOperation: "lighter", fillStyle: "", strokeStyle: "", lineWidth: 1, lineCap: "butt",
    shadowColor: "", shadowBlur: 0,
    save() { /* noop */ }, restore() { /* noop */ }, beginPath() { /* noop */ }, moveTo() { /* noop */ }, closePath() { /* noop */ },
    translate() { /* noop */ }, rotate() { /* noop */ }, arc() { /* noop */ }, fill() { /* noop */ },
    createRadialGradient: () => gradient, createLinearGradient: () => gradient,
    lineTo() { counts.lineTo += 1; },
    stroke() { counts.stroke += 1; },
    fillRect() { counts.fillRect += 1; },
    drawImage() { counts.drawImage += 1; },
    setTransform() { counts.setTransform += 1; },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

function installDocument() {
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => ({ width: 1, height: 1, getContext: () => makeStubContext({ drawImage: 0, fillRect: 0, stroke: 0, lineTo: 0, setTransform: 0 }) }),
  };
}

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Filled ellipse-union "butterfly" in a 600x600 canvas. */
function shapeInside(x: number, y: number): boolean {
  const ell = (cx: number, cy: number, rx: number, ry: number, a: number) => {
    const c = Math.cos(a), s = Math.sin(a), dx = Math.abs(x - 300) - cx, dy = y - 300 - cy;
    const u = dx * c + dy * s, v = -dx * s + dy * c;
    return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1;
  };
  return ell(150, -60, 150, 88, -0.42) || ell(105, 78, 92, 66, 0.5) || ell(0, 0, 11, 108, 0);
}

function filledPoints(n: number, seed = 1): Array<[number, number]> {
  const rnd = lcg(seed);
  const out: Array<[number, number]> = [];
  while (out.length < n) {
    const x = rnd() * 600, y = rnd() * 600;
    if (shapeInside(x, y)) out.push([x, y]);
  }
  return out;
}

function outlinePoints(n: number, seed = 3): Array<[number, number]> {
  const edge: Array<[number, number]> = [];
  for (let y = 1; y < 599; y += 1) {
    for (let x = 1; x < 599; x += 1) {
      if (shapeInside(x + 0.5, y + 0.5) && !(shapeInside(x - 0.5, y + 0.5) && shapeInside(x + 1.5, y + 0.5) && shapeInside(x + 0.5, y - 0.5) && shapeInside(x + 0.5, y + 1.5))) {
        edge.push([x + 0.5, y + 0.5]);
      }
    }
  }
  const rnd = lcg(seed);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i += 1) {
    const e = edge[Math.floor(rnd() * edge.length)];
    out.push([e[0] + (rnd() - 0.5) * 0.8, e[1] + (rnd() - 0.5) * 0.8]);
  }
  return out;
}

function scatterPoints(n: number, seed = 5): Array<[number, number]> {
  const rnd = lcg(seed);
  return Array.from({ length: n }, () => [rnd() * 600, rnd() * 600] as [number, number]);
}

function run(patch: AppearancePatch | null, points: Array<[number, number]>, frames = 16) {
  installDocument();
  const rt = createAppearanceRuntime();
  const counts: Counts = { drawImage: 0, fillRect: 0, stroke: 0, lineTo: 0, setTransform: 0 };
  const ctx = makeStubContext(counts);
  const cfg = patch ? patchAppearance(defaultAppearance(), patch)! : defaultAppearance();
  for (let f = 0; f < frames; f += 1) {
    rt.begin(cfg, 600, 600, 1, 1000 + f * 16.7, { x: 300, y: 300, r: 280 }, -9999, -9999, false, points.length);
    for (let i = 0; i < points.length; i += 1) {
      rt.draw(ctx, i, points[i][0], points[i][1], 0.2, -0.1, 1, "#ffcc66", 2, false);
    }
    rt.end(ctx);
  }
  return { rt, counts };
}

const STRUCTURE: AppearancePatch = { enabled: true, structure: { enabled: true } };

test("structure analysis finds the silhouette of a filled shape", () => {
  const { rt } = run(STRUCTURE, filledPoints(3000));
  const info = rt.inspect();
  assert.equal(info.ready, true);
  assert.ok(info.cells > 500, "inside cells");
  assert.ok(info.coverage > 0.1 && info.coverage < 0.6, "coverage " + info.coverage);
  assert.ok(Math.abs(info.centerX - 300) < 25, "centre x " + info.centerX);
  assert.ok(info.inner > 30 && info.inner < 120, "inner radius " + info.inner);
});

test("an outline-only shape is closed, filled and can host fill points", () => {
  const filled = run({ ...STRUCTURE, structure: { enabled: true, fill: { amount: 1, style: "Hex" } } }, outlinePoints(1800));
  const info = filled.rt.inspect();
  assert.equal(info.ready, true);
  assert.ok(info.cells > 800, "outline interior was filled: " + info.cells);
  assert.ok(info.fillPoints > 200, "fill points " + info.fillPoints);
});

test("a scatter with no coherent silhouette keeps structure features off", () => {
  const { rt } = run(STRUCTURE, scatterPoints(4000));
  assert.equal(rt.inspect().ready, false);
});

test("projects without the new groups still render (older saved settings)", () => {
  installDocument();
  const rt = createAppearanceRuntime();
  const legacy = defaultAppearance() as unknown as Record<string, unknown>;
  delete legacy.form;
  delete legacy.structure;
  legacy.enabled = true;
  const counts: Counts = { drawImage: 0, fillRect: 0, stroke: 0, lineTo: 0, setTransform: 0 };
  const ctx = makeStubContext(counts);
  const pts = filledPoints(500);
  assert.doesNotThrow(() => {
    for (let f = 0; f < 4; f += 1) {
      rt.begin(legacy as never, 600, 600, 1, 1000 + f * 16, { x: 300, y: 300, r: 250 }, 0, 0, false, pts.length);
      for (let i = 0; i < pts.length; i += 1) rt.draw(ctx, i, pts[i][0], pts[i][1], 0, 0, 1, "#fff", 2, false);
      rt.end(ctx);
    }
  });
  assert.equal(rt.inspect().ready, false);
});

test("structure features are off by default", () => {
  const { rt, counts } = run({ enabled: true }, filledPoints(2000));
  assert.equal(rt.inspect().ready, false);
  assert.equal(counts.stroke, 0, "no strands unless a strand form is chosen");
});

test("strand form draws flow-aligned strokes and petal form uses transforms", () => {
  const strands = run({ enabled: true, form: { kind: "Strand", align: "Flow" }, structure: { enabled: true } }, filledPoints(2500));
  assert.ok(strands.counts.stroke > 0 && strands.counts.lineTo > 1000, "strand strokes " + strands.counts.lineTo);
  const petals = run({ enabled: true, form: { kind: "Petal" }, structure: { enabled: true } }, filledPoints(1500));
  assert.ok(petals.counts.setTransform > 1000, "petal transforms " + petals.counts.setTransform);
});

test("strands can follow the flow field even when the other structure features are off", () => {
  const { rt, counts } = run({ enabled: true, form: { kind: "Strand", align: "Flow" } }, filledPoints(2500));
  assert.equal(rt.inspect().ready, true);
  assert.ok(counts.lineTo > 500);
});

test("every structure recipe renders without errors on filled and outline shapes", () => {
  for (const preset of structurePresets) {
    for (const points of [filledPoints(1800), outlinePoints(1200)]) {
      const { rt } = run(preset.patch, points, 10);
      assert.equal(rt.inspect().ready, true, preset.name);
    }
  }
});

test("rendering is deterministic", () => {
  const a = run(structurePresets[0].patch, filledPoints(1500), 8).counts;
  const b = run(structurePresets[0].patch, filledPoints(1500), 8).counts;
  assert.deepEqual(a, b);
});

test("edge emission and fill add companions but stay bounded", () => {
  const base = run(STRUCTURE, filledPoints(2000)).counts;
  const rich = run({ enabled: true, structure: { enabled: true, emission: { amount: 1, kind: "Dust", count: 3 }, fill: { amount: 1, style: "Square" } } }, filledPoints(2000)).counts;
  assert.ok(rich.fillRect > base.fillRect, "extra dots " + rich.fillRect + " vs " + base.fillRect);
});

test("settings normalise and patch deeply", () => {
  const n = normalizeAppearance({ structure: { ramp: { mode: "Axis", stops: ["#ff0000", "nope", "#00ff00", "#0000ff"], blend: 9 } }, form: { kind: "Nope" } });
  assert.equal(n.structure.ramp.mode, "Axis");
  assert.deepEqual(n.structure.ramp.stops, ["#ff0000", "#00ff00", "#0000ff"]);
  assert.equal(n.structure.ramp.blend, 1);
  assert.equal(n.form.kind, "Dot");
  const p = patchAppearance(n, { structure: { edge: { glow: 0.5 } } })!;
  assert.equal(p.structure.edge.glow, 0.5);
  assert.equal(p.structure.ramp.mode, "Axis", "other groups survive a deep patch");
  assert.deepEqual(patchAppearance(p, { structure: { ramp: { stops: ["#111111", "#222222"] } } })!.structure.ramp.stops, ["#111111", "#222222"]);
  const tooFew = normalizeAppearance({ structure: { ramp: { stops: ["#ff0000"] } } });
  assert.ok(tooFew.structure.ramp.stops.length >= 2);
});

test("the runtime stays self-contained for the code export", () => {
  installDocument();
  const source = createAppearanceRuntime.toString();
  const sandbox = { document: (globalThis as unknown as { document: unknown }).document };
  const factory = vm.runInNewContext("(" + source + ")", sandbox) as () => ReturnType<typeof createAppearanceRuntime>;
  const rt = factory();
  const counts: Counts = { drawImage: 0, fillRect: 0, stroke: 0, lineTo: 0, setTransform: 0 };
  const ctx = makeStubContext(counts);
  const cfg = patchAppearance(defaultAppearance(), structurePresets[1].patch)!;
  const pts = filledPoints(800);
  for (let f = 0; f < 8; f += 1) {
    rt.begin(cfg, 600, 600, 1, 1000 + f * 16, { x: 300, y: 300, r: 250 }, 0, 0, false, pts.length);
    for (let i = 0; i < pts.length; i += 1) rt.draw(ctx, i, pts[i][0], pts[i][1], 0, 0, 1, "#ff88cc", 2, false);
    rt.end(ctx);
  }
  assert.ok(counts.lineTo > 100, "export copy draws strands too");
});

test("cost stays inside a frame budget", () => {
  installDocument();
  const rt = createAppearanceRuntime();
  const counts: Counts = { drawImage: 0, fillRect: 0, stroke: 0, lineTo: 0, setTransform: 0 };
  const ctx = makeStubContext(counts);
  const cfg = patchAppearance(defaultAppearance(), structurePresets[0].patch)!;
  const pts = filledPoints(6000);
  for (let f = 0; f < 6; f += 1) {
    rt.begin(cfg, 600, 600, 1, 1000 + f * 16, { x: 300, y: 300, r: 250 }, 0, 0, false, pts.length);
    for (let i = 0; i < pts.length; i += 1) rt.draw(ctx, i, pts[i][0], pts[i][1], 0, 0, 1, "#ffcc66", 2, false);
    rt.end(ctx);
  }
  const t0 = performance.now();
  for (let f = 6; f < 26; f += 1) {
    rt.begin(cfg, 600, 600, 1, 1000 + f * 16, { x: 300, y: 300, r: 250 }, 0, 0, false, pts.length);
    for (let i = 0; i < pts.length; i += 1) rt.draw(ctx, i, pts[i][0], pts[i][1], 0, 0, 1, "#ffcc66", 2, false);
    rt.end(ctx);
  }
  const perFrame = (performance.now() - t0) / 20;
  assert.ok(perFrame < 40, "CPU cost per frame (stub canvas): " + perFrame.toFixed(1) + " ms");
});
