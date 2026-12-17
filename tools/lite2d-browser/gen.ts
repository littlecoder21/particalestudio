import { writeFileSync, mkdirSync } from "node:fs";
import { buildLite2D, DEFAULT_LITE2D, buildLite2DZip, type Lite2DSource } from "../../src/studio3d/export/lite2d/lite2dExport";
import type { CameraSettings, Project3D } from "../../src/studio3d/types";

function sphere(n: number): Lite2DSource {
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), t = new Float32Array(n), size = new Float32Array(n), alpha = new Float32Array(n), phase = new Float32Array(n), layer = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n, a = Math.acos(1 - 2 * u), b = Math.PI * (1 + Math.sqrt(5)) * i, x = Math.sin(a) * Math.cos(b), y = Math.cos(a), z = Math.sin(a) * Math.sin(b);
    pos.set([x * 1.2, y * 1.2, z * 1.2], i * 3); nrm.set([x, y, z], i * 3); t[i] = Math.min(0.999, 0.5 * (0.5 + 0.5 * x) + 0.5 * (0.5 + 0.5 * z)); size[i] = 0.6 + 0.8 * ((i * 7919) % 100) / 100; alpha[i] = 0.4 + 0.6 * ((i * 104729) % 100) / 100; phase[i] = ((i * 31337) % 1000) / 1000;
  }
  return { n, pos, nrm, t, size, alpha, phase, layer, radius: 1.2 };
}
const palette = [{ t: 0, color: "#ff3d81" }, { t: 0.45, color: "#ffb347" }, { t: 1, color: "#59d8ff" }];
const project = { name: "Sphere demo", count: 2000, layers: [{ palette: null, sizeMul: 1, opacityMul: 1 }], beams: [], behaviors: [], deformers: [],
  look: { palette, size: 0.012, sizeVariation: 0.35, sizeAttenuation: true, opacity: 0.85, emission: 1.1, shape: "soft", softness: 0.8, blend: "additive", glow: 0.5, glowRadius: 0.5, edgeBrightness: 0.5, depthFade: 0.6, depthColor: 0.1, velocityColor: 0, velocityStretch: 0, lighting: 0.5, lightAzimuth: 30, lightElevation: 40, grain: 0, spin: 0, trails: 0, exposure: 1.3, background: "#05060a", transparent: false, vignette: 0.3, autoNormalize: true },
  interaction: { tool: "repel", radius: 0.5, strength: 1.2, dragMode: "orbit", clickAction: "burst" } } as unknown as Project3D;
const camera: CameraSettings = { projection: "perspective", fov: 45, distance: 4, yaw: 0.4, pitch: 0.25, target: [0, 0, 0], near: 0.05, far: 60, autoRotate: 0.25 };
const n = Number(process.argv[2] || 2000);
const pkg = buildLite2D(project, sphere(n), camera, { ...DEFAULT_LITE2D });
mkdirSync(process.argv[3] || "/tmp/export", { recursive: true });
for (const f of pkg.files) writeFileSync((process.argv[3] || "/tmp/export") + "/" + f.path, f.content);
const out = process.argv[3] || "/tmp/export"; writeFileSync(out + "/single.html", pkg.singleHtml); writeFileSync(out + "/scene.zip", buildLite2DZip(pkg, "sphere-demo"));
console.log(JSON.stringify(pkg.sizes));
