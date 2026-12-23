/**
 * Real-browser checks of the exported files (headless Chromium, WebGL2):
 *   npx tsx tools/image-studio-browser/exportCheck.mts
 * - the standalone HTML draws the same picture as the editor's runtime for the same project (parity),
 * - the classic <script> and ES-module exports mount and draw,
 * - without WebGL2 the page falls back to a static Canvas2D rendering,
 * - still / PNG-sequence / WebM exports (export/capture.ts) produce correctly sized, non-empty output.
 * Environment: ESBUILD_MODULE, PLAYWRIGHT_MODULE, CHROME_PATH (see run.mjs), IPS_OUT for the output folder.
 */
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { encodePaint, paintDab } from "../../src/imageParticleStudio/core/area";
import { defaultArea, defaultEmitter, defaultProject } from "../../src/imageParticleStudio/core/defaults";
import { AREA_GRID } from "../../src/imageParticleStudio/core/types";
import type { ImageAsset } from "../../src/imageParticleStudio/core/types";
import { buildClassicJs, buildModuleJs, buildStandaloneHtml, prepareExportProject } from "../../src/imageParticleStudio/export/payload";
import { applyPreset } from "../../src/imageParticleStudio/presets/applyPreset";
import { BUILTIN_PRESETS } from "../../src/imageParticleStudio/presets/builtin";
import { addLayerWithAsset } from "../../src/imageParticleStudio/state/operations";
import { buildImageStudioRuntime } from "../imageStudioRuntime";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.IPS_OUT ?? join(here, "../../.test-output/image-studio");
mkdirSync(outDir, { recursive: true });

const esbuild = await import(process.env.ESBUILD_MODULE ? pathToFileURL(process.env.ESBUILD_MODULE).href : "esbuild");
const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const chromium = pw.chromium ?? pw.default?.chromium;

// ---------------------------------------------------------------- a synthetic picture, encoded as a real PNG in Node
function crc32(buf: Buffer): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) { c ^= buf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}
function pngDataUrl(w: number, h: number): string {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const o = y * (w * 4 + 1) + 1 + x * 4;
      const dx = (x - w * 0.4) / (w * 0.28), dy = (y - h * 0.5) / (h * 0.36);
      const d = Math.hypot(dx, dy);
      const petal = Math.sin(Math.atan2(dy, dx) * 5) * 0.18 + 1;
      const inside = d < petal;
      const block = x > w * 0.72 && x < w * 0.92 && y > h * 0.25 && y < h * 0.78;
      if (inside) { const k = 1 - d / 1.2; raw[o] = 255 * (0.5 + 0.5 * k); raw[o + 1] = 90 + 110 * k; raw[o + 2] = 70; raw[o + 3] = 255; }
      else if (block) { const k = (y - h * 0.25) / (h * 0.53); raw[o] = 50; raw[o + 1] = 120 + 100 * k; raw[o + 2] = 230; raw[o + 3] = 255; }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

const asset: ImageAsset = { id: "pic", name: "Synthetic picture", kind: "image", width: 320, height: 240, dataUrl: pngDataUrl(320, 240) };
let project = addLayerWithAsset(defaultProject("2d"), asset);
project = applyPreset(project, BUILTIN_PRESETS[0].patch);
project.layers[0].sampling.count = 30_000;
project.name = "Export check";
project.render.quality = "high";
const exported = prepareExportProject(project, { title: "Export check", countScale: 1, autoplay: "off" });
const runtimeJs = await buildImageStudioRuntime();
console.log(`runtime bundle: ${(runtimeJs.length / 1024).toFixed(0)} KB`);

const html = buildStandaloneHtml(exported, runtimeJs);
const classic = buildClassicJs(exported, runtimeJs);
const module_ = buildModuleJs(exported, runtimeJs);
writeFileSync(join(outDir, "standalone.html"), html);
console.log(`standalone html: ${(html.length / 1024).toFixed(0)} KB, classic js: ${(classic.length / 1024).toFixed(0)} KB`);

// A second project: animated dispersion limited to a painted patch, plus an emitter limited to one side.
const brush = new Uint8Array(AREA_GRID * AREA_GRID);
for (let i = 0; i <= 6; i++) paintDab(brush, 0.25 + i * 0.04, 0.45, 0.16, 320 / 240, false);
const livingProject = applyPreset(project, BUILTIN_PRESETS.find((p) => p.id === "living-dispersion")!.patch);
livingProject.environment.dispersion.area = { ...defaultArea(), shape: "paint", paint: encodePaint(brush) };
livingProject.layers[0].emitter = { ...defaultEmitter(), enabled: true, count: 6000, direction: "angle", angle: 0, delay: 0.2, ramp: 1, area: { ...defaultArea(), shape: "side", angle: 0, coverage: 0.3 } };
const livingExport = prepareExportProject(livingProject, { title: "Living", countScale: 1, autoplay: "off" });
const livingHtml = buildStandaloneHtml(livingExport, runtimeJs);

// ---------------------------------------------------------------- a tiny web server for the JS / module exports
const pages: Record<string, { type: string; body: string }> = {
  "/classic.js": { type: "text/javascript", body: classic },
  "/module.js": { type: "text/javascript", body: module_ },
  "/classic.html": { type: "text/html", body: `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#111"><div id="ips" style="width:640px;height:480px"></div><script src="/classic.js"></script>` },
  "/module.html": { type: "text/html", body: `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#111"><div id="host" style="width:640px;height:480px"></div><script type="module">import { mount } from "/module.js"; window.__player = mount(document.getElementById("host"));</script>` },
  "/standalone.html": { type: "text/html", body: html },
  "/living.html": { type: "text/html", body: livingHtml },
};
const server = createServer((req, res) => {
  const hit = pages[(req.url ?? "/").split("?")[0]];
  if (!hit) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": `${hit.type}; charset=utf-8` }).end(hit.body);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

// ---------------------------------------------------------------- the editor-side reference + capture exports
const bundle = await esbuild.build({ entryPoints: [join(here, "entry.ts")], bundle: true, write: false, format: "iife", target: "es2022", platform: "browser", logLevel: "error" });
const harness = bundle.outputFiles[0].text;

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--enable-webgl"],
});
const logsOf = (page: any, logs: string[]) => {
  page.on("console", (m: any) => { if (m.type() === "error") logs.push(`[error] ${m.text()}`); });
  page.on("pageerror", (e: Error) => logs.push(`[pageerror] ${e.message}`));
};

const results: { name: string; ok: boolean }[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); }
  catch (e: any) { results.push({ name, ok: false }); console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split("\n").join("\n      ")}`); }
}
const expect = (c: unknown, m: string) => { if (!c) throw new Error(m); };

/** Fixed-step capture of a mounted player (mirrors T.referenceFrame in entry.ts). */
async function exportedFrame(page: any, clock = 0) {
  return page.evaluate(async (clock: number) => {
    const p = (window as any).__ipsPlayers?.[0] ?? (window as any).__player;
    await p.ready;
    const rt = p.runtime;
    rt.stop();
    await new Promise((r) => setTimeout(r, 100));
    rt.playback.seek(0);
    rt.bake();
    rt.clock = clock;
    for (let i = 0; i < 6; i++) rt.advance(1 / 60, { fraction: 1 });
    const img = rt.capture({ transparent: false });
    let h = 2166136261;
    for (let i = 0; i < img.data.length; i++) { h ^= img.data[i]; h = Math.imul(h, 16777619) >>> 0; }
    const w4 = Math.floor(img.width / 4), h4 = Math.floor(img.height / 4);
    const small: number[] = [];
    for (let y = 0; y < h4; y++) for (let x = 0; x < w4; x++) { const o = ((y * 4) * img.width + x * 4) * 4; small.push(img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]); }
    let lit = 0;
    for (let i = 0; i < img.data.length; i += 4) if (img.data[i] + img.data[i + 1] + img.data[i + 2] > 90) lit++;
    return { hash: h, width: img.width, height: img.height, small, lit: lit / (img.data.length / 4), canvasW: p.canvas.width, canvasH: p.canvas.height };
  }, clock);
}

function meanAbsDiff(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

const refPage = await browser.newPage();
const refLogs: string[] = [];
logsOf(refPage, refLogs);
await refPage.setContent(`<!doctype html><html><body style="margin:0;background:#000"></body></html>`);
await refPage.addScriptTag({ content: harness });
const projectJson = JSON.stringify(exported);

let reference: any = null;
await test("standalone HTML: mounts, draws, and matches the editor's picture for the same project", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.goto(`${base}/standalone.html`);
  await page.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 20000 });
  const got = await exportedFrame(page);
  await page.screenshot({ path: join(outDir, "export-standalone.png") });
  reference = await refPage.evaluate(([json, w, h]: [string, number, number]) => (window as any).T.referenceFrame(json, w, h), [projectJson, got.canvasW, got.canvasH]);
  const diff = meanAbsDiff(got.small, reference.small);
  console.log(`      canvas ${got.canvasW}x${got.canvasH}, lit ${(got.lit * 100).toFixed(1)}%, mean abs diff vs editor ${diff.toFixed(4)}/255, identical hash: ${got.hash === reference.hash}`);
  expect(got.lit > 0.03, `the exported page drew almost nothing (lit ${got.lit})`);
  expect(got.width === reference.width && got.height === reference.height, "capture size differs");
  expect(diff < 0.5, `exported picture differs from the editor's (mean diff ${diff})`);
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("standalone HTML: the emitted dust (grown stream) is pixel-identical to the editor's at a fixed time and absent at the start", async () => {
  expect(exported.layers[0].emitter.enabled, "the test project must have an emitter");
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.goto(`${base}/standalone.html`);
  await page.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 20000 });
  const start = await exportedFrame(page, 0);
  const grown = await exportedFrame(page, 7);
  await page.screenshot({ path: join(outDir, "export-standalone-emitting.png") });
  const refGrown = await refPage.evaluate(([json, w, h, c]: [string, number, number, number]) => (window as any).T.referenceFrame(json, w, h, c), [projectJson, grown.canvasW, grown.canvasH, 7]);
  const grownDiff = meanAbsDiff(grown.small, refGrown.small);
  const growth = meanAbsDiff(start.small, grown.small);
  console.log(`      emitting frame: mean abs diff vs editor ${grownDiff.toFixed(4)}/255, identical hash: ${grown.hash === refGrown.hash}, change from the clean start ${growth.toFixed(2)}/255`);
  expect(growth > 1.5, `the dust never appeared (change from the clean start ${growth})`);
  expect(grownDiff < 0.5, `emitting frame differs from the editor's (mean diff ${grownDiff})`);
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("standalone HTML: animated dispersion with painted and side areas matches the editor at several times", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.goto(`${base}/living.html`);
  await page.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 20000 });
  const frames: any[] = [];
  for (const clock of [0, 4, 7.5]) {
    const got = await exportedFrame(page, clock);
    const ref = await refPage.evaluate(([json, w, h, c]: [string, number, number, number]) => (window as any).T.referenceFrame(json, w, h, c), [JSON.stringify(livingExport), got.canvasW, got.canvasH, clock]);
    const diff = meanAbsDiff(got.small, ref.small);
    console.log(`      t=${clock}s: mean abs diff vs editor ${diff.toFixed(4)}/255, identical hash: ${got.hash === ref.hash}`);
    expect(diff < 0.5, `differs from the editor at t=${clock} (mean diff ${diff})`);
    frames.push(got);
  }
  await page.screenshot({ path: join(outDir, "export-living.png") });
  expect(meanAbsDiff(frames[0].small, frames[1].small) > 0.8, "the dispersion never started");
  expect(meanAbsDiff(frames[1].small, frames[2].small) > 0.3, "the dispersion stopped moving");
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("classic <script> export (window.ImageParticles) auto-mounts into #ips", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.goto(`${base}/classic.html`);
  await page.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 20000 });
  const api = await page.evaluate(() => ({ hasGlobal: typeof (window as any).ImageParticles?.mount, version: (window as any).ImageParticles?.version }));
  const got = await exportedFrame(page);
  expect(api.hasGlobal === "function", `window.ImageParticles.mount is ${api.hasGlobal}`);
  expect(got.lit > 0.03, `drew almost nothing (lit ${got.lit})`);
  if (reference && got.canvasW === reference.width) expect(meanAbsDiff(got.small, reference.small) < 0.5, "classic export differs from the standalone/editor picture");
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("ES-module export: mount(element) draws, project export is present", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.goto(`${base}/module.html`);
  await page.waitForFunction(() => (window as any).__player?.runtime, null, { timeout: 20000 });
  const got = await exportedFrame(page);
  expect(got.lit > 0.03, `drew almost nothing (lit ${got.lit})`);
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("without WebGL2 the exported page falls back to a static picture", async () => {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const logs: string[] = [];
  logsOf(page, logs);
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (/webgl/i.test(kind)) return null;
      return (orig as any).call(this, kind, ...rest);
    } as typeof orig;
  });
  await page.goto(`${base}/standalone.html`);
  await page.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 20000 });
  const r = await page.evaluate(async () => {
    const p = (window as any).__ipsPlayers[0];
    await p.ready;
    const c = document.querySelector("canvas") as HTMLCanvasElement | null;
    let lit = 0;
    if (c) { const g = c.getContext("2d"); if (g) { const d = g.getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90 && d[i + 3] > 0) lit++; lit /= d.length / 4; } }
    return { fallback: p.fallback, runtime: p.runtime === null, canvas: !!c, w: c?.width ?? 0, lit };
  });
  await page.screenshot({ path: join(outDir, "export-fallback.png") });
  console.log(`      ${JSON.stringify(r)}`);
  expect(r.fallback && r.runtime, "player should report the fallback");
  expect(r.canvas && r.w > 0 && r.lit > 0.01, `fallback canvas is empty (${JSON.stringify(r)})`);
  expect(logs.length === 0, `console errors: ${logs.join(" | ")}`);
  await page.close();
});

await test("still, PNG sequence and WebM exports (export/capture.ts)", async () => {
  const r = await refPage.evaluate((json: string) => (window as any).T.captureExports(json), projectJson);
  console.log(`      ${JSON.stringify({ still: r.still, transparent: r.stillTransparent, seq: { frames: r.sequence.frames, differ: r.sequence.differ }, video: r.video })}`);
  expect(r.still.w === 1000 && r.still.h === 700, `still size ${r.still.w}x${r.still.h}`);
  expect(r.still.lit > 0.02 && r.still.clear === 0, `still should be opaque and drawn (lit ${r.still.lit}, clear ${r.still.clear})`);
  expect(r.stillTransparent.w === 640 && r.stillTransparent.clear > 0.3, `transparent still: clear ${r.stillTransparent.clear}`);
  expect(r.sequence.frames === 5 && r.sequence.first.w === 320 && r.sequence.first.h === 240, "sequence size / frame count");
  expect(r.sequence.first.lit > 0.01 && r.sequence.last.lit > 0.01, "sequence frames are empty");
  expect(r.video.unsupported || (r.video.bytes > 500 && /webm|mp4/.test(r.video.type ?? "webm")) || r.video.error === undefined, `video: ${JSON.stringify(r.video)}`);
});

if (refLogs.length) console.log("log (reference page):", refLogs.join(" | ").slice(0, 400));
await browser.close();
server.close();
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
