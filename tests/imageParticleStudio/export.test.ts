import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { defaultProject } from "../../src/imageParticleStudio/core/defaults";
import { parseProject } from "../../src/imageParticleStudio/core/project";
import type { ImageAsset, ImageProject } from "../../src/imageParticleStudio/core/types";
import {
  buildClassicJs, buildModuleJs, buildStandaloneHtml, escapeHtml, jsForScript, jsonForScript, pageBackground, prepareExportProject, readmeFor,
} from "../../src/imageParticleStudio/export/payload";
import { safeFileName } from "../../src/imageParticleStudio/export/safeName";
import { addAssetToLayer, addAnimLayer, addLayerWithAsset, addTrack } from "../../src/imageParticleStudio/state/operations";
import { applyPreset } from "../../src/imageParticleStudio/presets/applyPreset";
import { BUILTIN_PRESETS } from "../../src/imageParticleStudio/presets/builtin";
import { buildZip } from "../../src/studio3d/export/zip";

const asset = (id: string, extra: Partial<ImageAsset> = {}): ImageAsset => ({ id, name: id, kind: "image", width: 4, height: 4, dataUrl: `data:image/png;base64,${id}`, ...extra });

function sample(): ImageProject {
  let p = addLayerWithAsset(defaultProject("2d"), asset("one", { depthUrl: "data:image/png;base64,DEPTH" }));
  p = addAssetToLayer(p, p.activeLayer, asset("two"));
  p.layers[0].sampling.count = 200_000;
  p.name = "My </script> piece & more";
  return applyPreset(p, BUILTIN_PRESETS[0].patch);
}

test("prepareExportProject: scales counts, applies options, strips unused depth maps and leaves the input alone", () => {
  const p = sample();
  p.layers[0].depth.method = "brightness";
  const before = JSON.stringify(p);
  const out = prepareExportProject(p, { title: "  Poster  ", countScale: 0.25, quality: "low", autoplay: "on", interactive: false, transparent: true });
  assert.equal(JSON.stringify(p), before, "input project is not modified");
  assert.equal(out.layers[0].sampling.count, Math.round(p.layers[0].sampling.count * 0.25));
  assert.equal(out.name, "Poster");
  assert.equal(out.render.quality, "low");
  assert.equal(out.timeline.autoplay, true);
  assert.equal(out.interaction.enabled, false);
  assert.equal(out.background.mode, "transparent");
  assert.equal(out.assets.find((a) => a.id === "one")?.depthUrl, undefined, "depth map unused by the chosen method is not shipped");

  p.layers[0].depth.method = "depthmap";
  assert.ok(prepareExportProject(p).assets.find((a) => a.id === "one")?.depthUrl, "depth map kept when the layer uses it");
  p.layers[0].sampling.count = 2000;
  assert.equal(prepareExportProject(p, { countScale: 0.0001 }).layers[0].sampling.count, 500, "never below 500 particles");
});

test("unused assets are not exported", () => {
  const p = sample();
  p.assets.push(asset("orphan"));
  assert.equal(prepareExportProject(p).assets.some((a) => a.id === "orphan"), false);
});

test("jsonForScript and jsForScript cannot be broken out of a <script> element", () => {
  const evil = JSON.stringify({ name: "</script><script>alert(1)</script><!-- \u2028 \u2029" });
  const safe = jsonForScript(evil);
  assert.equal(/<\/?script/i.test(safe), false);
  assert.equal(safe.includes("<!--"), false);
  assert.equal(safe.includes("\u2028"), false);
  assert.deepEqual(JSON.parse(safe), JSON.parse(evil), "escaping does not change the data");
  const js = jsForScript('var a="</script>"; var b="<!--"; /</SCRIPT/');
  assert.equal(/<\/script/i.test(js), false);
  assert.equal(js.includes("<!--"), false);
  assert.equal(vm.runInNewContext(jsForScript('"</script>" + "<!--"')), "</script><!--", "escaped JS still evaluates to the same strings");
  assert.equal(escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
});

test("standalone HTML embeds the exact project and one runtime script", () => {
  const p = prepareExportProject(sample(), { title: "A <b>title</b>" });
  const html = buildStandaloneHtml(p, 'var __ips={autoMount(){},note:"</script>"};', p.name);
  assert.match(html, /^<!doctype html>/i);
  assert.equal((html.match(/<script/g) ?? []).length, 2, "one JSON block and one runtime script, nothing injected");
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2);
  const m = html.match(/<script type="application\/json" id="ips-project">([\s\S]*?)<\/script>/);
  assert.ok(m);
  const back = parseProject(m[1]);
  assert.equal(back.layers.length, p.layers.length);
  assert.equal(back.assets[0].dataUrl, p.assets[0].dataUrl);
  assert.deepEqual(back.layers[0].sampling, p.layers[0].sampling);
  assert.ok(html.includes("<title>A &lt;b&gt;title&lt;/b&gt;</title>"));
  assert.ok(html.includes("__ips.autoMount();"));
  assert.ok(html.includes(`background:${pageBackground(p)}`));
});

test("script and module exports carry the project as a string literal that parses back", () => {
  const p = prepareExportProject(sample());
  const classic = buildClassicJs(p, "var __ips={setDefaultProject(j){this.j=j},autoMount(){}};");
  const sandbox: Record<string, unknown> = { window: {}, document: { readyState: "complete", addEventListener() {} } };
  vm.runInNewContext(classic, sandbox);
  const stored = (sandbox.__ips as { j: string }).j;
  assert.equal(parseProject(stored).name, p.name);
  assert.ok(classic.includes("window.ImageParticles = __ips"));

  const mod = buildModuleJs(p, "var __ips={setDefaultProject(){},mount(){},autoMount(){}};");
  assert.match(mod, /export default __ips;/);
  assert.match(mod, /export const mount = __ips\.mount;/);
  assert.match(mod, /export const project = JSON\.parse\(__projectJson\);\n$/);
  const literal = mod.match(/const __projectJson = (".*");\n__ips\.setDefaultProject\(__projectJson\);/s);
  assert.ok(literal);
  assert.equal(JSON.parse(JSON.parse(literal[1])).name, p.name);
  assert.equal(mod.split(p.name).length - 1, 1, "the project is embedded once, not twice");
});

test("safeFileName keeps only letters, digits, space . _ - and never returns an empty name", () => {
  assert.equal(safeFileName("My: piece / v2 (final)?", "html"), "My piece v2 final.html");
  assert.equal(safeFileName("Façade 作品", ".png"), "Façade 作品.png");
  assert.equal(safeFileName("???", "zip"), "image-particles.zip");
  assert.equal(safeFileName("..hidden..", "json"), "hidden.json");
  assert.ok(safeFileName("x".repeat(500), "js").length < 100);
  assert.ok(readmeFor("T", 1234).includes("1,234"));
});

test("website package zip contains all files and round-trips through the zip writer", async () => {
  const p = prepareExportProject(sample());
  const zip = await buildZip([
    { path: "index.html", data: buildStandaloneHtml(p, "var __ips={};") },
    { path: "project.json", data: JSON.stringify(p) },
    { path: "README.txt", data: readmeFor("T", 10) },
  ]);
  assert.ok(zip.length > 200);
  assert.equal(String.fromCharCode(zip[0], zip[1]), "PK");
  const text = Buffer.from(zip).toString("latin1");
  for (const name of ["index.html", "project.json", "README.txt"]) assert.ok(text.includes(name), name);
});

test("a project with a timeline exports its tracks", () => {
  let p = sample();
  p = addAnimLayer(p);
  p = addTrack(p, p.timeline.layers[p.timeline.layers.length - 1].id, "camera.yaw", 0);
  const out = prepareExportProject(p);
  assert.ok(out.timeline.layers.some((l) => l.tracks.some((t) => t.path === "camera.yaw")));
});

test("the real player bundle builds, contains no </script, and exposes the player API", async () => {
  let build: (() => Promise<string>) | null = null;
  try {
    ({ buildImageStudioRuntime: build } = await import("../../tools/imageStudioRuntime"));
  } catch {
    return; // esbuild not installed in this environment: the browser test covers the bundle instead
  }
  const code = await build!();
  assert.ok(code.length > 20_000, `bundle is ${code.length} bytes`);
  assert.ok(code.startsWith("var __ips="));
  const ctx = vm.createContext({ console, setTimeout, clearTimeout, performance, URL, TextEncoder, TextDecoder });
  vm.runInContext(`${code}\nglobalThis.__api = __ips;`, ctx);
  const api = (ctx as { __api: Record<string, unknown> }).__api;
  for (const k of ["mount", "autoMount", "setDefaultProject", "version"]) assert.ok(k in api, `exports ${k}`);
  assert.equal(typeof api.mount, "function");
  const html = buildStandaloneHtml(prepareExportProject(sample()), code);
  assert.equal((html.match(/<script/g) ?? []).length, 2, "runtime does not smuggle in a <script> sequence");
});
