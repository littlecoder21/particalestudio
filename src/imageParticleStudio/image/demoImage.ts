/**
 * A built-in sample so the studio is never empty on first use: a luminous flower on a transparent background, painted on a
 * canvas. Transparent so the subject separates cleanly (edge dispersion, background removal) without any user image.
 */
import { newId } from "../core/defaults";
import type { ImageAsset } from "../core/types";
import { encodeCanvas } from "./ImageLoader";

export function makeDemoAsset(): ImageAsset {
  const W = 960, H = 1200;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");
  if (!g) throw new Error("Canvas 2D is not available");
  const cx = W / 2, cy = H * 0.4;

  // stem and leaves
  g.lineCap = "round";
  const stem = g.createLinearGradient(0, cy, 0, H);
  stem.addColorStop(0, "#3f8f5a"); stem.addColorStop(1, "#16422f");
  g.strokeStyle = stem; g.lineWidth = 16;
  g.beginPath(); g.moveTo(cx, cy + 40); g.bezierCurveTo(cx - 30, H * 0.62, cx + 40, H * 0.8, cx - 6, H - 40); g.stroke();
  for (const [s, y] of [[-1, 0.7], [1, 0.82]] as const) {
    g.save(); g.translate(cx + (s < 0 ? -10 : 4), H * y); g.rotate(s * 0.9);
    const leaf = g.createLinearGradient(0, 0, s * 170, -60);
    leaf.addColorStop(0, "#2f7d52"); leaf.addColorStop(1, "#7fd69a");
    g.fillStyle = leaf; g.beginPath(); g.ellipse(s * 90, 0, 110, 36, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }

  // petals: three rings, rotated, each with a radial gradient
  const rings = [
    { n: 12, len: 380, wid: 74, hue: 322, light: 52 },
    { n: 10, len: 300, wid: 70, hue: 338, light: 60 },
    { n: 8, len: 205, wid: 62, hue: 20, light: 68 },
  ];
  rings.forEach((r, ri) => {
    for (let i = 0; i < r.n; i++) {
      g.save();
      g.translate(cx, cy);
      g.rotate((i / r.n) * Math.PI * 2 + ri * 0.31);
      const grd = g.createLinearGradient(0, 0, 0, -r.len);
      grd.addColorStop(0, `hsl(${r.hue + 20} 90% ${r.light + 18}%)`);
      grd.addColorStop(0.6, `hsl(${r.hue} 85% ${r.light}%)`);
      grd.addColorStop(1, `hsl(${r.hue - 14} 80% ${r.light - 20}%)`);
      g.fillStyle = grd;
      g.globalAlpha = 0.96;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(r.wid * 1.2, -r.len * 0.25, r.wid * 0.9, -r.len * 0.85, 0, -r.len);
      g.bezierCurveTo(-r.wid * 0.9, -r.len * 0.85, -r.wid * 1.2, -r.len * 0.25, 0, 0);
      g.fill();
      g.globalAlpha = 0.35;
      g.strokeStyle = `hsl(${r.hue + 25} 95% 85%)`;
      g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(0, -r.len * 0.1); g.lineTo(0, -r.len * 0.85); g.stroke();
      g.restore();
    }
  });
  g.globalAlpha = 1;

  // glowing centre with seeds
  const core = g.createRadialGradient(cx, cy, 4, cx, cy, 90);
  core.addColorStop(0, "#fff3b0"); core.addColorStop(0.55, "#ffb347"); core.addColorStop(1, "#c4542a");
  g.fillStyle = core; g.beginPath(); g.arc(cx, cy, 88, 0, Math.PI * 2); g.fill();
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 78;
    g.fillStyle = `rgba(${90 + rnd() * 60},${30 + rnd() * 30},20,${0.35 + rnd() * 0.4})`;
    g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + rnd() * 3.5, 0, Math.PI * 2); g.fill();
  }

  return { id: newId("as"), name: "Sample flower", kind: "image", width: W, height: H, dataUrl: encodeCanvas(c) };
}
