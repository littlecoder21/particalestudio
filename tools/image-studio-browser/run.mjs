/**
 * Real-browser (headless Chromium, WebGL2) tests for Image Particle Studio's GPU runtime.
 *   node tools/image-studio-browser/run.mjs
 * Needs `esbuild` (ships with Vite) and `playwright` (PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs overrides resolution).
 * CHROME_PATH points at a Chromium binary when Playwright's own download is not installed.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const outDir = process.env.IPS_OUT ?? join(here, "../../.test-output/image-studio");
mkdirSync(outDir, { recursive: true });

const esbuild = await import(process.env.ESBUILD_MODULE ? pathToFileURL(process.env.ESBUILD_MODULE).href : "esbuild");
const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const chromium = pw.chromium ?? pw.default?.chromium;

const bundle = await esbuild.build({ entryPoints: [join(here, "entry.ts")], bundle: true, write: false, format: "iife", target: "es2022", platform: "browser", logLevel: "error" });
const code = bundle.outputFiles[0].text;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--enable-webgl"],
});
const page = await browser.newPage();
const logs = [];
page.on("console", (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"></body></html>`);
await page.addScriptTag({ content: code });

const results = [];
const only = process.env.IPS_ONLY?.split(",");
async function test(name, fn) {
  if (only && !only.some((o) => name.toLowerCase().includes(o.toLowerCase()))) return;
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); }
  catch (e) { results.push({ name, ok: false }); console.log(`FAIL  ${name}\n      ${String(e.message ?? e).split("\n").join("\n      ")}`); }
}
const expect = (c, m) => { if (!c) throw new Error(m); };
const run = (name, ...args) => page.evaluate(([n, a]) => window.T[n](...a), [name, args]);
const save = (name, url) => writeFileSync(join(outDir, name), Buffer.from(url.split(",")[1], "base64"));

const info = await run("info");
console.log("GL:", JSON.stringify(info));

await test("renderer compiles every program and draws a picture", async () => {
  const r = await run("basic");
  save("basic.png", r.url);
  expect(r.nan === 0, "NaN pixels");
  expect(r.lit > 0.05 && r.lit < 0.9, `unexpected coverage ${r.lit}`);
});

await test("GPU formation simulation matches the CPU mirror (all modes)", async () => {
  const r = await run("parity");
  const bad = Object.entries(r).filter(([, v]) => v.max > 0.02 || v.eMax > 0.01);
  console.log("      worst per-particle error:", Math.max(...Object.values(r).map((v) => v.max)).toExponential(2), " mean:", (Object.values(r).reduce((a, v) => a + v.mean, 0) / Object.keys(r).length).toExponential(2));
  expect(bad.length === 0, `parity failures: ${bad.map(([k, v]) => `${k} max=${v.max.toExponential(2)} e=${v.eMax.toExponential(2)}`).join("; ")}`);
});

await test("formation progress changes the picture", async () => {
  const r = await run("formationVisual");
  for (const [k, v] of Object.entries(r)) save(`formation-${k}.png`, v.url);
  expect(Math.abs(r["0"].lit - r["1"].lit) > 0.0 || r["0"].url !== r["1"].url, "no change");
  expect(r["1"].lit > 0.05, "formed image empty");
});

await test("all 30 deformers compile, stay finite and change the image", async () => {
  const r = await run("deformers");
  const flat = Object.entries(r).filter(([, v]) => v.diff < 0.02 || v.nan > 0 || v.lit < 0.002);
  expect(flat.length === 0, `deformers with no visible effect / invalid: ${flat.map(([k, v]) => `${k}(diff=${v.diff.toFixed(3)},lit=${v.lit.toFixed(3)})`).join(", ")}`);
});

await test("force fields move particles (and colliders hold them)", async () => {
  const r = await run("forces");
  const dead = Object.entries(r).filter(([, v]) => v.moved < 0.02 && !["floor", "sphere"].includes(Object.keys(r).find((k) => r[k] === v)));
  console.log("      ", Object.entries(r).map(([k, v]) => `${k}:${(v.moved * 100).toFixed(0)}%`).join(" "));
  expect(dead.length === 0, `forces with no effect: ${dead.map(([k]) => k)}`);
  expect(r.gravity.dy < -0.001, "gravity must pull down");
  expect(r.wind.dx > 0.001, "wind must push along its direction");
  expect(r.floor.moved >= 0 && r.sphere.moved >= 0, "collider produced invalid state");
});

await test("deformer panel shows exactly the parameters each deformer reads (no dead sliders)", async () => {
  const r = await run("deformerParams");
  const problems = [];
  for (const [type, v] of Object.entries(r)) {
    const dead = v.shown.filter((k) => !v.effective.includes(k));
    const hidden = v.effective.filter((k) => !v.shown.includes(k));
    if (dead.length) problems.push(`${type}: shown but no effect: ${dead.join(",")}`);
    if (hidden.length) problems.push(`${type}: effective but not shown: ${hidden.join(",")}`);
  }
  console.log("      checked", Object.keys(r).length, "types; e.g. waveH:", r.waveH.effective.join(","), "| expand:", r.expand.effective.join(","), "| turbulence:", r.turbulence.effective.join(","));
  expect(problems.length === 0, problems.join("\n      "));
});

await test("emitter: image starts clean, the stream grows, flies where told, vanishes, and is a pure function of time", async () => {
  const r = await run("emitter");
  save("emitter-established.png", r.url); save("emitter-clean.png", r.cleanUrl);
  console.log("      ", JSON.stringify({ atStart: +r.atStart.toFixed(3), beforeDelay: +r.beforeDelay.toFixed(3), growth: r.growth.map((v) => +v.toFixed(2)), burst: Object.fromEntries(Object.entries(r.burst).map(([k, v]) => [k, +v.toFixed(3)])), lod: r.lod, bounds: r.bounds }));
  expect(r.atStart < 0.02 && r.beforeDelay < 0.02, `the image must be clean before the first particle is born (${r.atStart}, ${r.beforeDelay})`);
  expect(r.growth[0] > 0.05, "the stream must appear after the start delay");
  expect(r.growth[0] < r.growth[1] && r.growth[1] < r.growth[2] && r.growth[2] < r.growth[3] * 1.02, `the stream must grow: ${r.growth}`);
  expect(r.dirs.left.dx < -4 && r.dirs.right.dx > 4, `horizontal directions: left dx=${r.dirs.left.dx.toFixed(1)} right dx=${r.dirs.right.dx.toFixed(1)}`);
  expect(r.dirs.up.dy < -4 && r.dirs.down.dy > 4, `vertical directions: up dy=${r.dirs.up.dy.toFixed(1)} down dy=${r.dirs.down.dy.toFixed(1)}`);
  expect(Math.abs(r.dirs.left.dy) < Math.abs(r.dirs.left.dx) && Math.abs(r.dirs.up.dx) < Math.abs(r.dirs.up.dy), "a stream flies along its axis");
  expect(Math.abs(r.radial.dx) < r.radial.imgW * 0.2 && Math.abs(r.radial.dy) < r.radial.imgW * 0.2 && r.radial.w > r.radial.imgW * 1.1, `radial emission surrounds the image (dx=${r.radial.dx.toFixed(1)}, width ${r.radial.w} vs ${r.radial.imgW})`);
  expect(r.burst.during > 0.1, "a burst is visible while its particles live");
  expect(r.burst.gap < 0.02, `particles vanish at the end of life: the gap between bursts must be the clean image (${r.burst.gap})`);
  expect(r.burst.next > 0.1, "the burst repeats");
  expect(r.rewind.same && r.rewind.differs && r.rewind.near, `emission must be a pure function of time: ${JSON.stringify(r.rewind)}`);
  expect(r.lod.half < r.lod.full * 0.75, `level of detail thins the pool (${r.lod.full} → ${r.lod.half})`);
  expect(Math.abs(r.lod.meanHalf - r.lod.meanFull) / r.lod.meanFull < 0.12 && r.lod.drift < 14, `a thinned stream keeps its look (mean ${r.lod.meanFull.toFixed(1)} → ${r.lod.meanHalf.toFixed(1)}, drift ${r.lod.drift.toFixed(1)})`);
  expect(r.bounds.overRight < 6, `a left-flying stream must not appear right of the image (${r.bounds.overRight}px)`);
  expect(r.bounds.overLeft <= r.bounds.allowedLeft + 14, `the stream must stop at its reach (${r.bounds.overLeft}px > ${r.bounds.allowedLeft.toFixed(0)}px)`);
  expect(r.bounds.overTop < 16 && r.bounds.overBottom < 16, "no sideways leakage without spread");
});

await test("emitter: dust follows the layer's colour mode, shape, glow, opacity and deformers", async () => {
  const r = await run("emitterLook");
  console.log("      ", JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, +v.toFixed(3)]))));
  const flat = Object.entries(r).filter(([, v]) => v < 0.05);
  expect(flat.length === 0, `no visible effect on the emitted particles: ${flat.map(([k]) => k)}`);
});

await test("emitter panel shows exactly the controls that matter (no dead sliders, nothing useful hidden)", async () => {
  const r = await run("emitterParams");
  const problems = [];
  for (const [state, v] of Object.entries(r)) {
    const dead = v.shown.filter((k) => !v.effective.includes(k));
    const hidden = v.effective.filter((k) => !v.shown.includes(k));
    if (dead.length) problems.push(`${state}: shown but no effect: ${dead.map((k) => `${k}(${v.weak[k]})`).join(", ")}`);
    if (hidden.length) problems.push(`${state}: effective but hidden: ${hidden.map((k) => `${k}(${v.weak[k]})`).join(", ")}`);
  }
  console.log("      states:", Object.entries(r).map(([k, v]) => `${k}=${v.shown.length}`).join(" "));
  expect(problems.length === 0, problems.join("\n      "));
});

await test("animated dispersion: clean start, grows, keeps moving, gathers, gusts, breathes, and stays inside its area", async () => {
  const r = await run("disperse");
  save("disperse.png", r.url);
  const { url, ...n } = r;
  console.log("      ", JSON.stringify(n, (k, v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v)));
  expect(r.atStart === 0, `clean before the delay: ${r.atStart}`);
  expect(r.growth[0] > 0 && r.growth[0] < r.growth[1] && r.growth[1] < r.growth[2], `the break-up grows: ${r.growth}`);
  expect(r.moving > 150, `particles keep moving: ${r.moving}`);
  expect(r.pure === 0, "same time, same picture");
  expect(r.leftDx < r.rightDx - 20, `direction: ${r.leftDx} vs ${r.rightDx}`);
  expect(r.gather > 150, "gather differs from flow");
  expect(r.gust > 50 && r.breathe > 50, `gust and breathe move: ${r.gust} ${r.breathe}`);
  expect(r.exhale < r.breatheMax * 0.1, `breathe re-forms: ${r.exhale} vs ${r.breatheMax}`);
  expect(r.areaN > 100 && r.areaMaxX < 0.55, `side area stays on its side: ${r.areaMaxX} (${r.areaN})`);
  expect(r.paintN > 40 && r.paintMaxY < 0.55, `painted area stays put: ${r.paintMaxY} (${r.paintN})`);
  expect(r.paintNone === 0, "an empty paint mask moves nothing");
});

await test("pointer interaction modes act on particles", async () => {
  const r = await run("interaction");
  console.log("      ", Object.entries(r).map(([k, v]) => `${k}:${(v.moved * 100).toFixed(0)}%`).join(" "));
  const dead = Object.entries(r).filter(([, v]) => !v.finite || v.moved < 0.005);
  expect(dead.length === 0, `interaction modes with no effect: ${dead.map(([k]) => k)}`);
});

await test("appearance: shapes, colour modes, glow, blur, blend", async () => {
  const r = await run("appearance");
  const flat = Object.entries(r).filter(([k, v]) => k !== "color:original" && v.diff < 0.01);
  expect(flat.length === 0, `no visible effect: ${flat.map(([k, v]) => `${k}(${v.diff.toFixed(3)})`).join(", ")}`);
});

await test("environment: ambient, background, streams, post-FX, dispersion, transparency", async () => {
  const r = await run("environment");
  const flat = Object.entries(r).filter(([k, v]) => k !== "transparent" && v.diff < 0.01);
  expect(flat.length === 0, `no visible effect: ${flat.map(([k, v]) => `${k}(${v.diff.toFixed(3)})`).join(", ")}`);
  expect(r.transparent.lit > 0.3, "transparent background should leave transparent pixels");
});

await test("3D camera orbit / orthographic / lighting change the view", async () => {
  const r = await run("camera3d");
  save("3d-a.png", r.urlA); save("3d-b.png", r.urlB);
  expect(r.orbitDiff > 1 && r.orthoDiff > 0.5 && r.lightDiff > 0.5, JSON.stringify({ o: r.orbitDiff, h: r.orthoDiff, l: r.lightDiff }));
});

await test("morphing moves particles onto the second image", async () => {
  const r = await run("morph");
  expect(r.total > 1, `no visible morph (${r.total})`);
  expect(r.reachedTarget > 0.9, `only ${(r.reachedTarget * 100).toFixed(0)}% reached the target`);
});

await test("level of detail thins and restores the image", async () => {
  const r = await run("lod");
  expect(r["0.5"].active < 20000 && r["0.25"].active < r["0.5"].active, "active counts must shrink");
  expect(r["0.5"].diff < 20, `thinned picture drifted too far (${r["0.5"].diff})`);
  expect(r.back.active === 20000, "restored count");
});

await test("all built-in presets render (emission presets at their settled time) (contact sheet saved)", async () => {
  const { out, url } = await run("presets");
  save("presets-sheet.png", url);
  const bad = Object.entries(out).filter(([, v]) => v.nan > 0 || v.lit < 0.004);
  expect(bad.length === 0, `presets that draw (almost) nothing or NaN: ${bad.map(([k, v]) => `${k}(lit=${v.lit.toFixed(4)})`).join(", ")}`);
  const same = Object.entries(out).filter(([, v]) => v.diff < 0.05);
  expect(same.length === 0, `presets that look identical to the plain picture: ${same.map(([k]) => k)}`);
});

await test("StudioRuntime end to end: decode, sample, morph chain image→text→shape, tweens, pointer, transparent capture", async () => {
  const r = await run("runtimeFlow");
  save("runtime-heart.png", r.url);
  console.log("      ", JSON.stringify({ slots: r.slots, scatter: +r.scatterDiff.toFixed(2), reform: +r.reformDiff.toFixed(2), pointer: +r.pointerDiff.toFixed(2), heart: +r.heartDiff.toFixed(1) }));
  expect(r.states.includes("ready") && !r.states.includes("error"), `states ${r.states}`);
  expect(r.total === 6000, `particles ${r.total}`);
  expect(r.assets.textKind === "text" && r.assets.shapeKind === "shape" && r.assets.url.startsWith("data:image/"), "assets");
  expect(r.firstLit > 0.03, "first image drawn");
  expect(JSON.stringify(r.slots) === JSON.stringify([0, 1, 1, 1]), `morph slot sequence ${r.slots}`);
  expect(r.heartDiff > 3, "morphing to the heart changes the picture");
  expect(r.scatterDiff > 1, "disassemble changes the picture");
  expect(r.reformDiff < r.scatterDiff * 0.5, "assemble restores the picture");
  expect(r.pointerDiff > 0.05, "pointer burst moves particles");
  expect(r.transparentFraction > 0.3, "transparent capture");
});

for (const count of [50_000, 250_000]) {
  await test(`performance snapshot: ${count} particles`, async () => {
    const r = await run("performance", count);
    save(`perf-${count}.png`, r.url);
    console.log(`      ${r.ms.toFixed(1)} ms/frame (software GL)`);
    expect(r.lit > 0.05, "nothing drawn");
  });
}

for (const l of logs.filter((x) => x.startsWith("[error]") || x.startsWith("[pageerror]") || x.includes("WebGL"))) console.log("log:", l.slice(0, 300));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
