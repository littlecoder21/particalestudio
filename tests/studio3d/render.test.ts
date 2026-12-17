import test from "node:test";
import assert from "node:assert/strict";
import { MIN_PARTICLES, countToSlider, defaultRenderSettings, normalizeRenderSettings, sliderToCount } from "../../src/studio3d/render/settings";
import { MAX_TIER, PERFORMANCE_TIER, autoStartTier, effectiveDpr, resolveQuality, simProfile } from "../../src/studio3d/render/quality";
import { AdaptiveQuality } from "../../src/studio3d/render/perfMonitor";
import { compatibility } from "../../src/studio3d/render/capabilities";
import type { QualityProfile } from "../../src/studio3d/types";

const HIGH: QualityProfile = { maxCount: 160000, dpr: 2, bloom: 2, maxSubsteps: 3, neighborStride: 5 };
const settings = (over: Record<string, unknown> = {}) => normalizeRenderSettings({ ...defaultRenderSettings(), ...over });

/* ───────────── settings ───────────── */
test("projects without a render block keep using WebGL in Auto mode", () => {
  const s = normalizeRenderSettings(undefined);
  assert.equal(s.engine, "webgl"); assert.equal(s.mode, "auto");
});
test("render settings are clamped and hostile values are ignored", () => {
  const s = normalizeRenderSettings({ engine: "directx", mode: 7, canvas: { maxDrawn: -5, dprCap: 99, roll: 1e9, sprite: "triangle" }, webgl: { resolutionScale: 5, bloom: "extreme" } });
  assert.equal(s.engine, "webgl"); assert.equal(s.mode, "auto");
  assert.equal(s.canvas.maxDrawn, 0); assert.equal(s.canvas.dprCap, 4); assert.equal(s.canvas.roll, 180); assert.equal(s.canvas.sprite, "auto");
  assert.equal(s.webgl.resolutionScale, 1); assert.equal(s.webgl.bloom, "auto");
});
test("both engines' settings survive a round trip regardless of the active engine", () => {
  const a = normalizeRenderSettings({ engine: "canvas", canvas: { sprite: "soft", roll: 30 }, webgl: { bloom: "low", resolutionScale: 0.7 } });
  const b = normalizeRenderSettings(JSON.parse(JSON.stringify({ ...a, engine: "webgl" })));
  assert.equal(b.canvas.sprite, "soft"); assert.equal(b.canvas.roll, 30); assert.equal(b.webgl.bloom, "low"); assert.equal(b.webgl.resolutionScale, 0.7);
});
test("particle count slider reaches the new minimum and the maximum and is monotonic", () => {
  assert.equal(sliderToCount(0, 160000), MIN_PARTICLES); assert.equal(sliderToCount(1000, 160000), 160000);
  let last = 0; for (let v = 0; v <= 1000; v += 10) { const c = sliderToCount(v, 160000); assert.ok(c >= last); last = c; }
  for (const c of [100, 250, 1000, 5000, 40000, 160000]) { const back = sliderToCount(countToSlider(c, 160000), 160000); assert.ok(Math.abs(back - c) / c < 0.08, `${c} → ${back}`); }
});

/* ───────────── quality ladder ───────────── */
test("quality tiers only get more expensive as the tier rises, and never touch the particle count", () => {
  const s = settings(); let prev = resolveQuality({ engine: "webgl", settings: s, tier: 0, base: HIGH });
  for (let t = 1; t <= MAX_TIER; t++) {
    const q = resolveQuality({ engine: "webgl", settings: s, tier: t, base: HIGH });
    assert.ok(q.resolutionScale >= prev.resolutionScale); assert.ok(q.bloomLevel >= prev.bloomLevel); assert.ok(q.simSubsteps >= prev.simSubsteps); assert.ok(q.neighborStride <= prev.neighborStride + 1e-9);
    assert.ok(!("count" in q)); prev = q;
  }
  assert.equal(prev.resolutionScale, 1); assert.equal(prev.bloomLevel, HIGH.bloom);
});
test("Performance and Quality pin their tier; Auto follows the controller", () => {
  assert.equal(resolveQuality({ engine: "webgl", settings: settings({ mode: "performance" }), tier: 6, base: HIGH }).tier, PERFORMANCE_TIER);
  assert.equal(resolveQuality({ engine: "webgl", settings: settings({ mode: "quality" }), tier: 0, base: HIGH }).tier, MAX_TIER);
  assert.equal(resolveQuality({ engine: "webgl", settings: settings(), tier: 3, base: HIGH }).tier, 3);
  assert.ok(resolveQuality({ engine: "webgl", settings: settings({ mode: "performance" }), tier: 6, base: HIGH }).pinned.resolution);
});
test("explicit overrides win over the tier and pin that parameter", () => {
  const q = resolveQuality({ engine: "webgl", settings: settings({ webgl: { resolutionScale: 0.6, bloom: "off", simulation: "fast" } }), tier: 6, base: HIGH });
  assert.equal(q.resolutionScale, 0.6); assert.equal(q.bloomLevel, 0); assert.equal(q.simSubsteps, 1); assert.ok(q.pinned.resolution && q.pinned.bloom && q.pinned.simulation);
  const c = resolveQuality({ engine: "canvas", settings: settings({ canvas: { dprCap: 1 } }), tier: 6, base: HIGH });
  assert.equal(c.dprCap, 1);
});
test("effective DPR and simulation profile never exceed the project's own limits", () => {
  const q = resolveQuality({ engine: "webgl", settings: settings(), tier: 2, base: HIGH });
  assert.ok(effectiveDpr(3, q) <= HIGH.dpr); const sp = simProfile(q, HIGH); assert.ok(sp.maxSubsteps <= HIGH.maxSubsteps); assert.equal(sp.maxCount, HIGH.maxCount);
  assert.equal(resolveQuality({ engine: "canvas", settings: settings(), tier: 6, base: HIGH }).dprCap, 2);
});
test("Auto start tier is conservative on weak devices", () => {
  assert.ok(autoStartTier({ engine: "webgl", cores: 4, coarsePointer: true, dpr: 3, particles: 200000 }) < autoStartTier({ engine: "webgl", cores: 16, dpr: 1, particles: 20000 }));
});

/* ───────────── adaptive controller (synthetic frame traces) ───────────── */
function run(start: number, secs: number, cost: (tier: number, i: number) => number, opt = {}) {
  const a = new AdaptiveQuality(start, opt); let now = 1000, changes: number[] = [];
  for (let i = 0; i < secs * 60; i++) { const ms = cost(a.tier, i); now += ms; const r = a.frame(ms, now); if (r !== null) changes.push(Math.round((now - 1000) / 1000)); }
  return { a, changes };
}
const jitter = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.4;
test("a steady 60 fps scene climbs to maximum quality and never steps down", () => {
  const { a } = run(3, 60, (_t, i) => 16.67 + jitter(i)); assert.equal(a.tier, MAX_TIER);
});
test("a heavy scene steps down one tier at a time to the floor and stays there", () => {
  const { a, changes } = run(6, 40, () => 38); assert.equal(a.tier, 0); assert.ok(changes.length === 6);
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i] >= changes[i - 1]);
});
test("a display locked to 30 Hz is not mistaken for a slow GPU", () => {
  const { a, changes } = run(5, 30, (_t, i) => 33.33 + jitter(i) * 0.5); assert.equal(a.tier, 5); assert.equal(changes.length, 0);
});
test("a scene that is only affordable below tier 4 settles instead of oscillating", () => {
  const { a, changes } = run(3, 240, (t, i) => (t >= 4 ? 30 : 15) + jitter(i)); assert.ok(a.tier <= 4); assert.ok(changes.length <= 8, `too many changes: ${changes.length}`);
  const late = changes.filter((c) => c > 120).length; assert.ok(late <= 2, `still oscillating late: ${late}`);
});
test("a single long stall (tab switch, debugger) does not change quality", () => {
  const a = new AdaptiveQuality(5); let now = 0; for (let i = 0; i < 100; i++) { now += 16.7; a.frame(16.7, now); } assert.equal(a.frame(900, now + 900), null); assert.equal(a.tier, 5);
});
test("reset forgets the window and can set a tier", () => {
  const a = new AdaptiveQuality(5); for (let i = 0; i < 80; i++) a.frame(16, i * 16); a.reset(2, 5000); assert.equal(a.tier, 2); assert.equal(a.stats().samples, 0);
});

/* ───────────── capabilities ───────────── */
const baseProject = (over: Record<string, unknown> = {}) => ({ look: { trails: 0, vignette: 0, glow: 0, grain: 0, velocityStretch: 0, velocityColor: 0, spin: 0, shape: "soft" }, beams: [], count: 1000, layers: [], behaviors: [], deformers: [], ...over }) as never;
test("a plain project is fully supported by both engines", () => {
  for (const e of ["canvas", "webgl"] as const) assert.equal(compatibility(e, { project: baseProject(), ap: null }).filter((c) => c.id !== "tone").length, 0);
});
test("features Canvas 2D cannot draw are reported, never removed", () => {
  const ap = new Float32Array(80); ap[0] = 1; ap[13 * 4 + 1] = 2; ap[16 * 4] = 1;
  const ids = compatibility("canvas", { project: baseProject({ look: { trails: 0, vignette: 0, glow: 1, grain: 0.3, velocityStretch: 0, velocityColor: 0, spin: 0, shape: "soft" } }), ap }).map((c) => c.id);
  for (const id of ["grain", "bloom", "ap-core", "ap-forms", "ap-structure"]) assert.ok(ids.includes(id), id);
  assert.ok(compatibility("webgl", { project: baseProject(), ap: null, settings: { roll: 20, rollSpeed: 0 } }).some((c) => c.id === "roll"));
});
