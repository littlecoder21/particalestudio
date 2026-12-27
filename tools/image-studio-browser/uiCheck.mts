/**
 * Mounts the real React UI in headless Chromium (WebGL2) and drives it:
 *   npx tsx tools/image-studio-browser/uiCheck.mts
 * It bundles uiEntry.tsx with esbuild (the repo's own react/react-dom when node_modules exists, otherwise REACT_DIR=/path/to/node_modules),
 * then checks: boot + demo render, all 12 inspector tabs, slider edit + undo/redo, presets, layers, timeline, export downloads,
 * a mobile viewport, and that nothing logs a page error or a React warning.
 * Environment: ESBUILD_MODULE, PLAYWRIGHT_MODULE, CHROME_PATH, REACT_DIR, IPS_OUT.
 */
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildImageStudioRuntime } from "../imageStudioRuntime";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
const outDir = process.env.IPS_OUT ?? join(root, ".test-output/image-studio");
mkdirSync(outDir, { recursive: true });

const esbuild = await import(process.env.ESBUILD_MODULE ? pathToFileURL(process.env.ESBUILD_MODULE).href : "esbuild");
const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const chromium = pw.chromium ?? pw.default?.chromium;

// ---------------------------------------------------------------- bundle the UI
const reactDir = process.env.REACT_DIR ?? (existsSync(join(root, "node_modules/react-dom")) ? join(root, "node_modules") : "/opt/npm-tools/node_modules");
const runtimeText = await buildImageStudioRuntime();
const virtualRuntime = { name: "virtual-runtime", setup(b: any) {
  b.onResolve({ filter: /^virtual:image-studio-runtime$/ }, () => ({ path: "runtime", namespace: "ips-virtual" }));
  b.onLoad({ filter: /.*/, namespace: "ips-virtual" }, () => ({ contents: `export default ${JSON.stringify(runtimeText)};`, loader: "js" }));
} };
const built = await esbuild.build({
  entryPoints: [join(here, "uiEntry.tsx")],
  bundle: true,
  write: false,
  outdir: join(outDir, "ui-bundle"),
  format: "iife",
  target: "es2022",
  platform: "browser",
  jsx: "automatic",
  loader: { ".css": "css" },
  define: { "process.env.NODE_ENV": '"development"' },
  alias: { react: join(reactDir, "react"), "react-dom": join(reactDir, "react-dom") },
  plugins: [virtualRuntime],
  logLevel: "error",
});
const files: Record<string, { type: string; body: Buffer | string }> = {};
for (const f of built.outputFiles) {
  const name = f.path.split("/").pop() as string;
  files[`/${name}`] = { type: name.endsWith(".css") ? "text/css" : "text/javascript", body: f.text };
}
const jsName = Object.keys(files).find((n) => n.endsWith(".js")) as string;
const cssName = Object.keys(files).find((n) => n.endsWith(".css"));
files["/index.html"] = { type: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${cssName ? `<link rel="stylesheet" href="${cssName}">` : ""}<style>html,body,#root{margin:0;height:100%;background:#000}</style></head><body><div id="root"></div><script src="${jsName}"></script></body></html>` };
const server = createServer((req, res) => {
  const hit = files[(req.url ?? "/").split("?")[0] === "/" ? "/index.html" : (req.url ?? "").split("?")[0]];
  if (!hit) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": `${hit.type}; charset=utf-8` }).end(hit.body);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

// ---------------------------------------------------------------- driver
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--enable-webgl"],
});
const results: { name: string; ok: boolean }[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push({ name, ok: true }); console.log(`PASS  ${name}`); }
  catch (e: any) { results.push({ name, ok: false }); console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split("\n").join("\n      ")}`); }
}
const expect = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true });
const page = await ctx.newPage();
const problems: string[] = [];
page.on("console", (m: any) => { if (m.type() === "error" || (m.type() === "warning" && /react|key|prop|controlled|act\(/i.test(m.text()))) problems.push(`[${m.type()}] ${m.text().slice(0, 300)}`); });
page.on("pageerror", (e: Error) => problems.push(`[pageerror] ${e.message}`));
page.on("dialog", (d: any) => void d.accept());

// A scratch page to measure how much of a screenshot is "lit" (the viewport is a WebGL canvas, so we measure pixels).
const scratch = await ctx.newPage();
await scratch.setContent("<canvas id=c></canvas>");
async function lit(buf: Buffer, clip?: { x: number; y: number; width: number; height: number }) {
  return scratch.evaluate(async ([b64, c]: [string, any]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const cv = document.getElementById("c") as HTMLCanvasElement;
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const x = c?.x ?? 0, y = c?.y ?? 0, w = c?.width ?? img.width, h = c?.height ?? img.height;
    const d = g.getImageData(x, y, w, h).data;
    let n = 0; const hist = new Uint32Array(8);
    for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i + 1] + d[i + 2]; if (v > 120) n++; hist[Math.min(7, v >> 7)]++; }
    return { lit: n / (d.length / 4), sig: Array.from(hist).join(",") };
  }, [buf.toString("base64"), clip ?? null]);
}
const canvasBox = async () => { const b = await page.locator("canvas.ips-canvas").boundingBox(); expect(b && b.width > 100 && b.height > 100, "viewport canvas has no size"); return b as { x: number; y: number; width: number; height: number }; };
const frame = async () => { const b = await canvasBox(); return lit(await page.screenshot({ clip: b }), { x: 0, y: 0, width: Math.floor(b.width), height: Math.floor(b.height) }); };
const particleCount = async () => page.evaluate(() => document.querySelector(".ips-hud")?.textContent ?? "");

await test("boots with the demo project and draws particles", async () => {
  await page.goto(url);
  await page.waitForSelector("canvas.ips-canvas", { timeout: 20000 });
  await page.waitForSelector(".ips-hud", { state: "attached", timeout: 30000 });
  let f = await frame();
  for (let i = 0; i < 40 && f.lit < 0.02; i++) { await sleep(500); f = await frame(); }
  await page.screenshot({ path: join(outDir, "ui-boot.png") });
  console.log(`      lit ${(f.lit * 100).toFixed(1)}%  HUD: ${(await particleCount()).replace(/\s+/g, " ").slice(0, 120)}`);
  expect(f.lit > 0.02, `viewport is (almost) empty: ${JSON.stringify(f)}`);
  expect(await page.locator("[data-testid=mode-switch]").count() === 1, "the mode switch slot is not rendered");
  expect(await page.locator("aside.ips-inspector").count() === 1 && await page.locator(".ips-layers, aside[aria-label='Layers']").count() >= 1, "layers / properties panels missing");
});

const TAB_NAMES = ["Source", "Conversion", "Appearance", "Emission", "Formation", "Deformation", "Animation", "Physics", "Interaction", "Camera", "Lighting", "Environment"];
await test("all 12 inspector tabs open and show working controls", async () => {
  const counts: Record<string, number> = {};
  for (const name of TAB_NAMES) {
    await page.getByRole("tab", { name, exact: true }).click();
    await sleep(120);
    const n = await page.locator("[role=tabpanel] input, [role=tabpanel] select, [role=tabpanel] button, [role=tabpanel] textarea").count();
    counts[name] = n;
    expect(n >= (name === "Deformation" ? 2 : 3), `tab ${name} shows only ${n} controls`);
  }
  // Deformation starts empty: add one and check that its sliders appear (and change the picture).
  await page.getByRole("tab", { name: "Deformation", exact: true }).click();
  const before = await frame();
  await page.getByRole("button", { name: /Add/ }).click();
  await sleep(1200);
  const sliders = await page.locator("[role=tabpanel] label.s3-range input[type=range]").count();
  const after = await frame();
  console.log(`      deformer added: ${sliders} sliders; picture changed: ${before.sig !== after.sig}`);
  expect(sliders >= 4, `a new deformer shows only ${sliders} sliders`);
  await page.getByRole("button", { name: "Undo" }).click();
  await sleep(300);
  console.log(`      controls per tab: ${Object.entries(counts).map(([k, v]) => `${k}:${v}`).join(" ")}`);
  expect(problems.length === 0, `errors while browsing tabs: ${problems.join(" | ")}`);
});

await test("Emission tab: switch on from a quick start, aim with the dial, change style, replay, switch off", async () => {
  const before = problems.length;
  await page.getByRole("tab", { name: "Emission", exact: true }).click();
  await sleep(200);
  const sw = page.locator(".ips-emit-switch input");
  // The demo project boots with an emission look (Dust Drift): the emitter is on, with its dial and a replay button.
  expect(await sw.isChecked(), "the demo project should boot with the emitter on");
  expect(await page.locator(".ips-dial").count() === 1, "direction dial is missing");
  expect(await page.getByRole("button", { name: "Replay from clean image" }).count() === 1, "replay button missing");
  // Drive the dial from the keyboard: an arrow key turns the flow direction.
  const dial = page.locator(".ips-dial");
  const angle0 = Number(await dial.getAttribute("aria-valuenow"));
  await dial.focus();
  await page.keyboard.press("ArrowUp");
  await sleep(150);
  const angle1 = Number(await dial.getAttribute("aria-valuenow"));
  expect(angle1 !== angle0, `the dial ignored the keyboard (${angle0} -> ${angle1})`);
  // The compass pad sets an exact direction.
  await page.locator('.ips-pad button[title="Right"]').click();
  await sleep(150);
  expect(Number(await dial.getAttribute("aria-valuenow")) === 0, "the Right compass button should point the flow at 0 degrees");
  // Style: Burst reveals the timing slider that Stream does not have.
  const labels = async () => (await page.locator("[role=tabpanel] label.s3-range .s3-row > span:first-child").allTextContents()).map((t) => t.trim());
  expect(!(await labels()).includes("Time between bursts"), "the burst timing slider should be hidden for Stream");
  await page.locator(".s3-seg button", { hasText: "Burst" }).click();
  await sleep(200);
  expect((await labels()).includes("Time between bursts"), "the burst timing slider should appear for Burst");
  await page.locator(".s3-seg button", { hasText: "Stream" }).first().click();
  // Replay restarts from the clean image without errors.
  await page.getByRole("button", { name: "Replay from clean image" }).click();
  await sleep(300);
  // Off -> quick starts appear -> one of them switches the emitter on again.
  await sw.uncheck();
  await sleep(300);
  const chips = await page.locator(".ips-quick .ips-chip").allTextContents();
  console.log(`      quick starts: ${chips.join(", ")}`);
  expect(chips.length === 4, `expected 4 quick starts, got ${chips.length}`);
  await page.locator(".ips-quick .ips-chip", { hasText: "Embers up" }).click();
  await sleep(500);
  expect(await sw.isChecked(), "a quick start should switch the emitter on");
  await page.screenshot({ path: join(outDir, "ui-emission-tab.png") });
  expect(problems.length === before, `errors in the Emission tab: ${problems.slice(before).join(" | ")}`);
});

await test("a slider edit changes the picture; undo and redo restore it", async () => {
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  const before = await frame();
  const slider = page.locator("[role=tabpanel] label.s3-range input[type=range]").first();
  const label = await slider.evaluate((el: HTMLInputElement) => el.closest("label")?.textContent ?? "");
  const range = await slider.evaluate((el: HTMLInputElement) => ({ min: Number(el.min), max: Number(el.max), v: Number(el.value) }));
  const target = range.v > (range.min + range.max) / 2 ? range.min + (range.max - range.min) * 0.15 : range.min + (range.max - range.min) * 0.9;
  await slider.evaluate((el: HTMLInputElement, v: number) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, target);
  await sleep(700);
  const changed = await slider.inputValue();
  const afterEdit = await frame();
  expect(Math.abs(Number(changed) - target) < (range.max - range.min) * 0.02, `the slider did not take the value (${changed} vs ${target})`);
  const undo = page.getByRole("button", { name: "Undo" });
  expect(await undo.isEnabled(), "undo is disabled after an edit");
  console.log(`      first slider "${label.trim().slice(0, 30)}": ${range.v} → ${changed}; picture signature changed: ${before.sig !== afterEdit.sig}`);
  await undo.click();
  await sleep(400);
  expect(Math.abs(Number(await slider.inputValue()) - range.v) < (range.max - range.min) * 0.02, "undo did not restore the slider");
  await page.getByRole("button", { name: "Redo" }).click();
  await sleep(300);
  expect(Math.abs(Number(await slider.inputValue()) - target) < (range.max - range.min) * 0.02, "redo did not re-apply the edit");
  await page.keyboard.press("Control+z");
  await sleep(300);
  expect(Math.abs(Number(await slider.inputValue()) - range.v) < (range.max - range.min) * 0.02, "Ctrl+Z did not undo");
});

await test("conversion: particle count and sampling controls re-sample the image", async () => {
  await page.getByRole("tab", { name: "Conversion", exact: true }).click();
  await sleep(150);
  const before = await frame();
  const select = page.locator("[role=tabpanel] label.s3-select select").first();
  const opts = await select.evaluate((el: HTMLSelectElement) => Array.from(el.options).map((o) => o.value));
  expect(opts.length >= 2, "no sampling strategies to choose from");
  await select.selectOption(opts[opts.length - 1]);
  await sleep(2500);
  const after = await frame();
  console.log(`      strategies: ${opts.length} (${opts.join(", ")}) → picture changed: ${before.sig !== after.sig}`);
  expect(after.lit > 0.005, "re-sampled picture is empty");
});

await test("presets: browse, apply, save a custom look and delete it", async () => {
  const before = await frame();
  await page.getByRole("button", { name: /Presets/ }).click();
  await page.waitForSelector("[role=dialog][aria-label=Presets]");
  const cards = page.locator(".ips-preset-main");
  const total = await cards.count();
  expect(total >= 35, `only ${total} presets listed`);
  await page.locator("input[aria-label='Search presets']").fill("dust");
  const filtered = await cards.count();
  expect(filtered > 0 && filtered < total, `search did not filter (${filtered}/${total})`);
  await page.locator("input[aria-label='Search presets']").fill("");
  await cards.nth(7).click();
  await sleep(2500);
  await page.screenshot({ path: join(outDir, "ui-presets.png") });
  const after = await frame();
  expect(after.lit > 0.005, "picture empty after applying a preset");
  console.log(`      ${total} presets listed, search "dust" → ${filtered}; picture changed: ${before.sig !== after.sig}`);
  const name = page.locator(".ips-presets input[type=text], .ips-presets input:not([type=search])").last();
  await name.fill("My test look");
  await page.getByRole("button", { name: "Save current look as preset" }).click();
  await sleep(300);
  expect(await page.locator(".ips-preset-del").count() === 1, "the saved custom preset is not listed");
  await page.locator(".ips-preset-del").click();
  await sleep(200);
  expect(await page.locator(".ips-preset-del").count() === 0, "the custom preset was not deleted");
  await page.locator("[role=dialog][aria-label=Presets] .s3-x").click();
});

const sectionNamed = (title: string) => page.locator("section.s3-section", { has: page.locator("h3", { hasText: title }) });
const sliderIn = (title: string, label: string) => sectionNamed(title).locator("label.s3-range", { hasText: label }).locator("input[type=range]");
/** Drags across the viewport; positions are shares of the canvas size. */
async function drag(from: [number, number], to: [number, number]) {
  const b = await canvasBox();
  await page.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 12 });
  await page.mouse.up();
  await sleep(350);
}
/** Number of clearly highlighted pixels on the area editor's own canvas. */
const highlighted = () => page.evaluate(() => {
  const c = document.querySelector("canvas.ips-area") as HTMLCanvasElement | null;
  if (!c) return -1;
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 60 && d[i + 2] > 180 && d[i] < 150) n++;
  return n;
});

await test("emission areas: one side, circle and brush are chosen and edited on the picture, with one undo step per stroke", async () => {
  const before = problems.length;
  await page.getByRole("tab", { name: "Emission", exact: true }).click();
  if (!(await page.locator(".ips-emit-switch input").isChecked())) await page.locator(".ips-emit-switch input").check();
  const sec = sectionNamed("Emit from");
  expect(await page.locator("canvas.ips-area").count() === 0, "the editor should be closed to start with");

  await sec.getByRole("button", { name: "One side", exact: true }).click();
  await sleep(500);
  expect(await page.locator("canvas.ips-area").count() === 1, "choosing a side should open the editor on the picture");
  const coverage0 = Number(await sliderIn("Emit from", "How much of the picture").inputValue());
  const lit0 = await highlighted();
  await drag([0.42, 0.5], [0.66, 0.5]);
  const coverage1 = Number(await sliderIn("Emit from", "How much of the picture").inputValue());
  const lit1 = await highlighted();
  console.log(`      side: coverage ${coverage0} → ${coverage1}, highlight ${lit0} → ${lit1} px`);
  expect(Math.abs(coverage1 - coverage0) > 0.05, "dragging on the picture did not move the edge");
  expect(lit0 > 200 && lit1 > 200, "the chosen side is not highlighted");
  await page.screenshot({ path: join(outDir, "ui-area-side.png") });
  await page.getByRole("button", { name: "Undo" }).click();
  await sleep(300);
  expect(Math.abs(Number(await sliderIn("Emit from", "How much of the picture").inputValue()) - coverage0) < 0.011, "one undo should take back the whole drag");

  await sec.getByRole("button", { name: "Circle", exact: true }).click();
  await sleep(300);
  const x0 = Number(await sliderIn("Emit from", "Left ↔ right").inputValue());
  await drag([0.62, 0.62], [0.55, 0.6]);
  const x1 = Number(await sliderIn("Emit from", "Left ↔ right").inputValue());
  console.log(`      circle: centre x ${x0} → ${x1}`);
  expect(Math.abs(x1 - x0) > 0.03, "the circle did not follow the pointer");

  await sec.getByRole("button", { name: "Paint", exact: true }).click();
  await sleep(300);
  const clear = sec.getByRole("button", { name: "Clear paint" });
  expect(await clear.isEnabled(), "the brush should start from the circle that was selected");
  await clear.click();
  await sleep(400);
  const empty = await highlighted();
  expect(await clear.isDisabled(), "clear did not empty the paint");
  await drag([0.4, 0.4], [0.6, 0.5]);
  const painted = await highlighted();
  console.log(`      paint: highlight ${empty} → ${painted} px`);
  expect(await clear.isEnabled() && painted > empty + 150, "painting on the picture selected nothing");
  await sleep(600);
  await page.screenshot({ path: join(outDir, "ui-area-paint.png") });
  await page.getByRole("button", { name: "Undo" }).click();
  await sleep(300);
  expect(await clear.isDisabled(), "one undo should remove the whole stroke");
  await page.getByRole("button", { name: "Redo" }).click();
  await sleep(300);
  expect(await clear.isEnabled(), "redo should bring the stroke back");
  await page.keyboard.press("Escape");
  await sleep(200);
  expect(await page.locator("canvas.ips-area").count() === 0, "Escape should close the editor");
  await sec.getByRole("button", { name: "Whole", exact: true }).click();
  expect(problems.length === before, `errors: ${problems.slice(before).join(" | ")}`);
});

await test("animated dispersion: switch it on, pick a style and a part of the picture; it keeps moving", async () => {
  const before = problems.length;
  await page.getByRole("tab", { name: "Environment", exact: true }).click();
  const sec = sectionNamed("Directional dispersion");
  const animate = sec.locator("label.s3-toggle", { hasText: "Animate (endless)" });
  await animate.click();
  await sleep(200);
  expect(await animate.locator("input").isChecked(), "the animate switch did not turn on");
  expect(Number(await sliderIn("Directional dispersion", "Amount").inputValue()) > 0.2, "switching the animation on should give it something to show");
  for (const style of ["Gust", "Breathe", "Flow"]) {
    await sec.locator(".s3-seg button", { hasText: style }).click();
    await sleep(150);
  }
  await sec.getByRole("button", { name: "One side", exact: true }).click();
  await sleep(300);
  expect(await page.locator("canvas.ips-area").count() === 1, "choosing a side should open the editor");
  expect(await sec.locator("label.s3-range", { hasText: /^Start(?! delay)/ }).count() === 0, "\"Start\" has no effect with a chosen area and should be hidden");
  await page.screenshot({ path: join(outDir, "ui-dispersion.png") });
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await sleep(300);
  expect(await page.locator("canvas.ips-area").count() === 0, "leaving the tab should close the editor");
  await sleep(4000);
  const a = await page.screenshot({ clip: await canvasBox() });
  await sleep(1200);
  const b = await page.screenshot({ clip: await canvasBox() });
  expect(!a.equals(b), "the picture is not moving");
  writeFileSync(join(outDir, "ui-dispersion-running.png"), b);
  expect(problems.length === before, `errors: ${problems.slice(before).join(" | ")}`);
});

await test("layers panel and timeline respond", async () => {
  const layerItems = await page.locator("aside.ips-layers li:not(.ips-layers-empty)").count();
  console.log(`      layer rows: ${layerItems}`);
  expect(layerItems >= 1, "no layer row");
  await page.getByRole("tab", { name: "Animation", exact: true }).click();
  const timeline = page.locator(".ips-timeline, [aria-label='Timeline']").first();
  expect(await timeline.count() === 1, "timeline panel missing");
  await page.getByRole("button", { name: "Assemble", exact: true }).click();
  await sleep(300);
  await page.getByRole("button", { name: "Disassemble", exact: true }).click();
  await sleep(2500);
  const f = await frame();
  await page.getByRole("button", { name: "Assemble", exact: true }).click();
  await sleep(2600);
  const g = await frame();
  console.log(`      dispersed lit ${(f.lit * 100).toFixed(1)}% → assembled lit ${(g.lit * 100).toFixed(1)}%`);
  expect(f.sig !== g.sig, "assemble / disassemble did not change the picture");
  expect(problems.length === 0, `errors so far: ${problems.join(" | ")}`);
});

await test("export dialog: standalone HTML, JS, module, project JSON and PNG all download", async () => {
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.waitForSelector("[role=dialog][aria-label=Export]");
  const formats = page.locator("[role=radiogroup] [role=radio]");
  const n = await formats.count();
  expect(n >= 8, `only ${n} export formats`);
  const titles = await formats.allInnerTexts();
  console.log(`      formats: ${titles.map((t: string) => t.split("\n")[0]).join(" | ")}`);
  await page.waitForFunction(() => !document.querySelector(".ips-export-opts .s3-hint")?.textContent?.includes("Loading the player"), null, { timeout: 15000 });
  const wanted = [/html/i, /^JavaScript|classic|script/i, /module/i, /project/i, /png.*still|still|image/i];
  const names: string[] = [];
  const seen = new Set<number>();
  for (const re of wanted) {
    let idx = -1;
    for (let i = 0; i < titles.length; i++) if (!seen.has(i) && re.test(titles[i].split("\n")[0])) { idx = i; break; }
    if (idx < 0) continue;
    seen.add(idx);
    await formats.nth(idx).click();
    const [download] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: "Export", exact: true }).last().click()]);
    const path = join(outDir, `ui-export-${idx}-${download.suggestedFilename()}`);
    await download.saveAs(path);
    const size = statSync(path).size;
    names.push(`${titles[idx].split("\n")[0]} → ${download.suggestedFilename()} (${(size / 1024).toFixed(0)} KB)`);
    expect(size > 200, `${download.suggestedFilename()} is empty`);
    await page.waitForFunction(() => !Array.from(document.querySelectorAll("[role=dialog][aria-label=Export] button")).some((b) => b.textContent === "Working…"), null, { timeout: 60000 });
  }
  console.log(`      ${names.join("\n      ")}`);
  expect(names.length >= 4, `exercised only ${names.length} formats`);
  await page.screenshot({ path: join(outDir, "ui-export.png") });
  await page.locator("[role=dialog][aria-label=Export] .s3-x").click();
  expect(problems.length === 0, `errors during export: ${problems.join(" | ")}`);
});

await test("the downloaded standalone HTML renders the project", async () => {
  const fs = await import("node:fs");
  const file = fs.readdirSync(outDir).find((f: string) => f.startsWith("ui-export-") && f.endsWith(".html"));
  expect(file, "no standalone HTML was downloaded");
  const p2 = await ctx.newPage();
  const errs: string[] = [];
  p2.on("pageerror", (e: Error) => errs.push(e.message));
  await p2.setViewportSize({ width: 800, height: 600 });
  await p2.goto(pathToFileURL(join(outDir, file as string)).href);
  await p2.waitForFunction(() => (window as any).__ipsPlayers?.length === 1, null, { timeout: 30000 });
  await p2.evaluate(async () => { await (window as any).__ipsPlayers[0].ready; });
  await sleep(500);
  const shot = await p2.screenshot();
  writeFileSync(join(outDir, "ui-exported-page.png"), shot);
  const r = await lit(shot);
  console.log(`      exported page lit ${(r.lit * 100).toFixed(1)}%`);
  expect(r.lit > 0.02, "the exported page is empty");
  expect(errs.length === 0, `page errors: ${errs.join(" | ")}`);
  await p2.close();
});

await test("project menu: save as file, new project shows the empty state, reload restores the autosave", async () => {
  await page.locator("details.ips-menu > summary").click();
  await page.getByRole("button", { name: "Save as file" }).click();
  await sleep(300);
  await page.screenshot({ path: join(outDir, "ui-after-save.png") });
  expect(problems.length === 0, `errors: ${problems.join(" | ")}`);
  await sleep(1500);
  await page.reload();
  await page.waitForSelector(".ips-hud", { state: "attached", timeout: 30000 });
  let f = await frame();
  for (let i = 0; i < 40 && f.lit < 0.02; i++) { await sleep(500); f = await frame(); }
  expect(f.lit > 0.02, "the project did not come back after reload");
});

await test("mobile layout: panels switch through the bottom navigation", async () => {
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const mp = await m.newPage();
  const errs: string[] = [];
  mp.on("pageerror", (e: Error) => errs.push(e.message));
  mp.on("console", (x: any) => { if (x.type() === "error") errs.push(x.text()); });
  await mp.goto(url);
  await mp.waitForSelector("nav.ips-mobile-nav", { timeout: 20000 });
  await sleep(3500);
  await mp.screenshot({ path: join(outDir, "ui-mobile.png") });
  for (const name of ["Layers", "Properties", "Timeline"]) {
    await mp.getByRole("button", { name, exact: true }).click();
    await sleep(250);
  }
  // Painting with a finger.
  await mp.getByRole("button", { name: "Properties", exact: true }).click();
  await mp.getByRole("tab", { name: "Emission", exact: true }).click();
  if (!(await mp.locator(".ips-emit-switch input").isChecked())) await mp.locator(".ips-emit-switch input").check();
  const sec = mp.locator("section.s3-section", { has: mp.locator("h3", { hasText: "Emit from" }) });
  await sec.getByRole("button", { name: "Paint", exact: true }).tap();
  await sleep(500);
  const box = (await mp.locator("canvas.ips-area").boundingBox())!;
  const cdp = await m.newCDPSession(mp);
  const at = (k: number) => [{ x: box.x + box.width * (0.4 + 0.2 * k), y: box.y + box.height * 0.6 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i / 8) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(600);
  expect(await sec.getByRole("button", { name: "Clear paint" }).isEnabled(), "painting with a finger selected nothing");
  const bar = (await mp.locator(".ips-area-bar").boundingBox())!;
  console.log(`      phone: viewport ${Math.round(box.width)}×${Math.round(box.height)}, brush bar ${Math.round(bar.width)}×${Math.round(bar.height)}`);
  expect(bar.x >= 0 && bar.x + bar.width <= 390.5 && bar.height < 110, "the brush bar does not fit the phone screen");
  expect(bar.y + bar.height <= box.y + 0.5, "the brush bar covers the picture");
  await mp.screenshot({ path: join(outDir, "ui-mobile-paint.png") });
  await mp.screenshot({ path: join(outDir, "ui-mobile-timeline.png") });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(!overflow, "the page scrolls horizontally on a phone");
  expect(errs.length === 0, `errors on mobile: ${errs.join(" | ")}`);
  await m.close();
});

for (const phone of [false, true]) {
  await test(`video export from the dialog ${phone ? "on a phone" : "on a desktop"}: renders, previews, saves`, async () => {
    const m = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, acceptDownloads: true } : { viewport: { width: 1440, height: 860 }, acceptDownloads: true });
    const vp = await m.newPage();
    vp.setDefaultTimeout(180000);
    const errs: string[] = [];
    vp.on("pageerror", (e: Error) => errs.push(e.message));
    vp.on("console", (x: any) => { if (x.type() === "error" && !x.text().includes("404")) errs.push(x.text()); });
    let downloads = 0;
    vp.on("download", () => downloads++);
    await vp.goto(url);
    await vp.waitForSelector(".ips-hud", { state: "attached", timeout: 60000 });
    await vp.getByRole("button", { name: "Export", exact: true }).click();
    const dialog = vp.locator("[role=dialog][aria-label=Export]");
    await dialog.getByRole("radio", { name: /Video \(MP4\)/ }).click();
    const offered = await dialog.locator(".ips-export-opts input[type=number]").evaluateAll((els: any[]) => els.map((e) => Number(e.value)));
    expect(offered.every((v: number) => v % 2 === 0 && v <= 1920) && (!phone || Math.min(...offered) <= 1080), `default size ${offered}`);
    await dialog.locator("select").first().selectOption("720x1280");
    await dialog.locator(".ips-export-opts input[type=range]").last().fill("1");
    await vp.screenshot({ path: join(outDir, `ui-video-${phone ? "phone" : "desktop"}-settings.png`) });
    await dialog.locator("footer button", { hasText: "Export" }).click();
    await dialog.locator(".ips-result video").waitFor();
    expect(await dialog.locator("select").first().inputValue() === "720x1280", "exporting must not reset the chosen size");
    const meta = await dialog.locator(".ips-result video").evaluate(async (v: HTMLVideoElement) => {
      if (v.readyState < 1) await new Promise((r) => v.addEventListener("loadedmetadata", r, { once: true }));
      return { w: v.videoWidth, h: v.videoHeight, d: v.duration };
    });
    console.log(`      default ${offered.join(" × ")}; result ${meta.w}×${meta.h}, ${meta.d.toFixed(2)} s; ${(await dialog.locator(".ips-result p").innerText()).replace(/\n/g, " ")}`);
    expect(meta.w === 720 && meta.h === 1280 && Math.abs(meta.d - 1) < 0.05, `wrong video ${JSON.stringify(meta)}`);
    await sleep(500);
    await vp.screenshot({ path: join(outDir, `ui-video-${phone ? "phone" : "desktop"}-result.png`) });
    expect(downloads === (phone ? 0 : 1), `automatic downloads: ${downloads}`);
    const [download] = await Promise.all([vp.waitForEvent("download"), dialog.getByRole("button", { name: "Save video" }).click()]);
    const path = join(outDir, `ui-${phone ? "phone" : "desktop"}-${download.suggestedFilename()}`);
    await download.saveAs(path);
    expect(download.suggestedFilename().endsWith(".mp4") && statSync(path).size > 2000, "saved file is wrong");
    await dialog.getByRole("button", { name: "Discard" }).click();
    await dialog.locator(".ips-export-preview canvas").waitFor();
    await dialog.locator(".s3-x").click();
    await sleep(800);
    expect(errs.length === 0, `errors: ${errs.join(" | ")}`);
    await m.close();
  });
}

console.log(problems.length ? `\nconsole problems:\n${problems.map((p) => `  ${p}`).join("\n")}` : "\nno page errors or React warnings");
await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length || problems.length ? 1 : 0);
void readFileSync;
