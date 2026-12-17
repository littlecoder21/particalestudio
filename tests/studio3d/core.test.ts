import test from "node:test";
import assert from "node:assert/strict";
import { createCanvasCore, type CanvasFrame } from "../../src/studio3d/render/lite2dCore.js";

type Call = { kind: "rect" | "img"; x: number; y: number; w: number; h: number; alpha: number; style: string };
function fakeCtx() {
  const calls: Call[] = [];
  const ctx = { fillStyle: "", globalAlpha: 1, imageSmoothingEnabled: true,
    fillRect(x: number, y: number, w: number, h: number) { calls.push({ kind: "rect", x, y, w, h, alpha: ctx.globalAlpha, style: ctx.fillStyle }); },
    drawImage(_s: unknown, x: number, y: number, w: number, h: number) { calls.push({ kind: "img", x, y, w, h, alpha: ctx.globalAlpha, style: "" }); } };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}
const createCanvas = () => ({ getContext: () => ({ createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }) });

function frame(points: number[][], over: Partial<CanvasFrame> = {}): CanvasFrame {
  const n = points.length, pos = new Float32Array(n * 3);
  points.forEach((p, i) => pos.set(p, i * 3));
  const lut = new Uint8Array(256 * 16); for (let i = 0; i < lut.length; i += 4) { lut[i] = 255; lut[i + 1] = 180; lut[i + 2] = 90; lut[i + 3] = 255; }
  return {
    n, pos, nrm: new Float32Array(n * 3), t: new Float32Array(n).fill(0.5), size: new Float32Array(n).fill(1), alpha: new Float32Array(n).fill(1), phase: new Float32Array(n).fill(0.5), layer: new Uint8Array(n),
    W: 200, H: 200, cx: 100, cy: 100, ex: 0, ey: 0, ez: 3, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, ortho: false, near: 0.05, ps: 100,
    rollC: 1, rollS: 0, focus: 3, range: 1, baseSize: 0.04, sizeVar: 0, sizeAtt: true, opacity: 0.8, norm: 1, colScale: 1, edge: 0, depthFade: 0, depthColor: 0, velColor: 0,
    lighting: 0, lx: 0, ly: 0, lz: 1, softness: 0.8, spriteKind: "square", layerSize: [1, 1, 1, 1], layerOpacity: [1, 1, 1, 1], lut, lutId: 1, slices: 1, ...over,
  };
}

test("perspective projection matches the pinhole equations", () => {
  // camera at z=3 looking down -z, fov 90° → pixel scale = H/2 = 100 px per unit at depth 1. A point at (1,0,0) is 3 units deep: x = 100 + 100·1/3.
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  core.draw(ctx, frame([[1, 0, 0], [0, 0.6, 0]]));
  assert.equal(calls.length, 2);
  const centres = calls.map((c) => [c.x + c.w / 2, c.y + c.h / 2]).sort((a, b) => a[0] - b[0]);
  const side = centres.find((c) => c[0] > 110)!, up = centres.find((c) => c[1] < 95)!;
  assert.ok(Math.abs(side[0] - (100 + 100 / 3)) < 1.5, `x ${side[0]}`); assert.ok(Math.abs(side[1] - 100) < 1.5);
  assert.ok(Math.abs(up[1] - (100 - (100 * 0.6) / 3)) < 1.5, `y ${up[1]}`);
});
test("nearer particles are drawn larger than farther ones (perspective size)", () => {
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  core.draw(ctx, frame([[0, 0, 1.5], [0, 0, -1.5]], { baseSize: 0.08 }));
  const sizes = calls.map((c) => c.w).sort((a, b) => a - b); assert.ok(sizes[1] > sizes[0], sizes.join(","));
});
test("particles behind the camera and off-screen are culled", () => {
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  const st = core.draw(ctx, frame([[0, 0, 5], [50, 0, 0], [0, 0, 0]]));
  assert.equal(calls.length, 1); assert.equal(st.culled, 2);
});
test("orthographic projection ignores depth for position and size", () => {
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  core.draw(ctx, frame([[0.5, 0, 1], [0.5, 0, -1]], { ortho: true, ps: 100, sizeAtt: true }));
  assert.equal(calls.length, 2); assert.equal(Math.round(calls[0].x), Math.round(calls[1].x)); assert.equal(calls[0].w, calls[1].w);
});
test("roll rotates the image about the view axis", () => {
  const core = createCanvasCore({ createCanvas }), a = fakeCtx(), b = fakeCtx();
  core.draw(a.ctx, frame([[1, 0, 0]])); core.draw(b.ctx, frame([[1, 0, 0]], { rollC: 0, rollS: 1 }));
  const ax = a.calls[0].x - 100, by = b.calls[0].y - 100; assert.ok(ax > 20 && by > 20, "x offset became a y offset");
});
test("depth slices paint far particles before near ones (painter order)", () => {
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  core.draw(ctx, frame([[0, 0, 1.6], [0.2, 0, -1.6]], { slices: 6, baseSize: 0.05 }));
  assert.equal(calls.length, 2); assert.ok(calls[0].x > calls[1].x - 5 || calls[0].w < calls[1].w, "far (smaller) first");
  assert.ok(calls[0].w <= calls[1].w);
});
test("grouping: thousands of similar particles cost a handful of context state changes", () => {
  const pts: number[][] = []; for (let i = 0; i < 4000; i++) pts.push([Math.sin(i) * 0.8, Math.cos(i * 1.3) * 0.8, Math.sin(i * 0.7) * 0.8]);
  const core = createCanvasCore({ createCanvas }), { ctx } = fakeCtx(); const st = core.draw(ctx, frame(pts));
  assert.ok(st.drawn >= 3500); assert.ok(st.groups <= 12, `groups ${st.groups}`);
});
test("sub-pixel particles dim instead of disappearing, and invisible ones are skipped", () => {
  const core = createCanvasCore({ createCanvas }), { ctx, calls } = fakeCtx();
  core.draw(ctx, frame([[0, 0, 0]], { baseSize: 0.015, norm: 3 })); assert.equal(calls.length, 1); assert.equal(calls[0].w, 1);
  const none = fakeCtx(); core.draw(none.ctx, frame([[0, 0, 0]], { opacity: 0.001, norm: 1 })); assert.equal(none.calls.length, 0);
});
test("beam reflection adds a second additive pass without moving the particle", () => {
  const core = createCanvasCore({ createCanvas }), a = fakeCtx(), b = fakeCtx();
  core.draw(a.ctx, frame([[0.3, 0, 0]]));
  core.draw(b.ctx, frame([[0.3, 0, 0]], { beamFn: (_i, _x, _y, _z, out) => { out.k = 1; out.t = 0.9; } }));
  assert.equal(a.calls.length, 1); assert.equal(b.calls.length, 2); assert.equal(b.calls[0].x, b.calls[1].x);
});
test("sprite shapes: soft sprites are built once per colour bucket and reused", () => {
  let made = 0; const mk = (w: number, h: number) => { made++; return createCanvas(w, h) as never; };
  const core = createCanvasCore({ createCanvas: mk }), { ctx } = fakeCtx();
  const pts: number[][] = []; for (let i = 0; i < 300; i++) pts.push([Math.sin(i) * 0.7, Math.cos(i) * 0.7, 0]);
  core.draw(ctx, frame(pts, { spriteKind: "soft", baseSize: 0.12 })); const first = made; core.draw(ctx, frame(pts, { spriteKind: "soft", baseSize: 0.12 }));
  assert.ok(first >= 1 && first <= 12, `sprites ${first}`); assert.equal(made, first);
});
