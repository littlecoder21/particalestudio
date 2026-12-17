import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { buildLite2D, buildLite2DZip, DEFAULT_LITE2D, packLite2D, type Lite2DSource } from "../../src/studio3d/export/lite2d/lite2dExport";
import { crc32, zipStore } from "../../src/studio3d/export/lite2d/zipStore";
import type { CameraSettings, Project3D } from "../../src/studio3d/types";

function sphere(n: number): Lite2DSource {
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), t = new Float32Array(n), size = new Float32Array(n), alpha = new Float32Array(n), phase = new Float32Array(n), layer = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, a = Math.acos(1 - 2 * u), b = Math.PI * (1 + Math.sqrt(5)) * i, x = Math.sin(a) * Math.cos(b), y = Math.cos(a), z = Math.sin(a) * Math.sin(b);
    pos.set([x * 1.2, y * 1.2, z * 1.2], i * 3); nrm.set([x, y, z], i * 3); t[i] = u; size[i] = 0.6 + 0.8 * ((i * 7919) % 100) / 100; alpha[i] = 0.4 + 0.6 * ((i * 104729) % 100) / 100; phase[i] = ((i * 31337) % 1000) / 1000; layer[i] = i % 2;
  }
  return { n, pos, nrm, t, size, alpha, phase, layer, radius: 1.2 };
}
const palette = [{ t: 0, color: "#ff5a36" }, { t: 0.5, color: "#ffd166" }, { t: 1, color: "#9ad1ff" }];
const project = { name: "Test <scene> & co", count: 1000, layers: [{ palette: null, sizeMul: 1, opacityMul: 1 }, { palette: [{ t: 0, color: "#fff" }], sizeMul: 1.4, opacityMul: 0.8 }], beams: [], behaviors: [], deformers: [],
  look: { palette, size: 0.0075, sizeVariation: 0.35, sizeAttenuation: true, opacity: 0.85, emission: 1.1, shape: "soft", softness: 0.8, blend: "additive", glow: 0.5, glowRadius: 0.5, edgeBrightness: 0.4, depthFade: 0.5, depthColor: 0, velocityColor: 0, velocityStretch: 0, lighting: 0.4, lightAzimuth: 30, lightElevation: 40, grain: 0, spin: 0, trails: 0, exposure: 1.3, background: "#05060a", transparent: false, vignette: 0.3, autoNormalize: true },
  interaction: { tool: "repel", radius: 0.35, strength: 1, dragMode: "orbit", clickAction: "burst" } } as unknown as Project3D;
const camera: CameraSettings = { projection: "perspective", fov: 45, distance: 4, yaw: 0.4, pitch: 0.2, target: [0, 0, 0], near: 0.05, far: 60, autoRotate: 0.25 };

test("packing is 14 bytes per particle and round-trips within quantisation error", () => {
  const src = sphere(1000), p = packLite2D(project, src, 0);
  assert.equal(p.bytes.length, 14 * 1000); assert.equal(p.n, 1000);
  const q = new Int16Array(p.bytes.buffer.slice(0, 6000));
  let worst = 0; for (let i = 0; i < 3000; i++) worst = Math.max(worst, Math.abs((q[i] / 32767) * p.extent - src.pos[i]));
  assert.ok(worst < p.extent / 32767 + 1e-6, `position error ${worst}`);
  const o = 6000 + 3000; for (let i = 0; i < 1000; i++) { assert.ok(Math.abs((p.bytes[o + i] / 255) - src.t[i]) <= 1 / 255 + 1e-6); }
});
test("a particle limit exports a prefix of the (shuffled) formation", () => {
  const p = packLite2D(project, sphere(1000), 250); assert.equal(p.n, 250); assert.equal(p.bytes.length, 14 * 250);
});
test("the package has every file, escapes the title, and is dependency-free", () => {
  const pkg = buildLite2D(project, sphere(500), camera, DEFAULT_LITE2D);
  assert.deepEqual(pkg.files.map((f) => f.path), ["index.html", "style.css", "particle-canvas.js", "particle-scene.js", "README.md"]);
  const html = pkg.files[0].content; assert.ok(html.includes("Test &lt;scene&gt; &amp; co")); assert.ok(!/three|webgl|https?:\/\//i.test(html + pkg.files[1].content + pkg.files[2].content));
  assert.ok(pkg.singleHtml.includes("PARTICLE_CANVAS_SCENE") && pkg.singleHtml.includes("createCanvasCore"));
  assert.ok(pkg.sizes.engine < 24 * 1024, `engine ${pkg.sizes.engine}`); assert.equal(pkg.particles, 500);
});
test("the scene file is valid JSON data and carries the camera, palettes and options", () => {
  const pkg = buildLite2D(project, sphere(100), camera, { ...DEFAULT_LITE2D, autoRotate: false, zoom: "always", transparent: true });
  const js = pkg.files[3].content, m = js.match(/^window\.PARTICLE_CANVAS_SCENE=(.*);\n$/s); assert.ok(m);
  const scene = JSON.parse(m![1]); assert.equal(scene.config.count, 100); assert.equal(scene.config.camera.autoRotate, 0); assert.equal(scene.config.options.zoom, "always"); assert.equal(scene.config.palettes.length, 4); assert.equal(scene.config.layers.length, 4);
  assert.equal(Buffer.from(scene.data, "base64").length, 1400);
});
test("a </script> sequence in the data can never break the single-file HTML", () => {
  const p = { ...project, name: "x</script><b>" } as Project3D; const pkg = buildLite2D(p, sphere(20), camera, DEFAULT_LITE2D);
  assert.equal((pkg.singleHtml.match(/<\/script>/g) ?? []).length, 2);
});
test("zip: valid structure, correct CRCs, stored entries", () => {
  const zip = zipStore([{ path: "a/b.txt", content: "hello" }, { path: "c.js", content: "x".repeat(1000) }]), dv = new DataView(zip.buffer, zip.byteOffset);
  assert.equal(dv.getUint32(0, true), 0x04034b50); const end = zip.length - 22; assert.equal(dv.getUint32(end, true), 0x06054b50); assert.equal(dv.getUint16(end + 10, true), 2);
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  const pkg = buildLite2D(project, sphere(50), camera, DEFAULT_LITE2D), z2 = buildLite2DZip(pkg, "folder"); assert.ok(z2.length > pkg.sizes.total);
});
test("the generated engine source is up to date with its readable sources", () => {
  try { execFileSync(process.execPath, ["tools/build-lite2d.mjs", "--check"], { stdio: "pipe" }); } catch (e) { const msg = String((e as { stderr?: Buffer }).stderr ?? e); if (/esbuild|ENOENT|Cannot find/.test(msg)) return; assert.fail(msg); }
});
