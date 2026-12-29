/** Small shaded previews of the shapes, drawn on a 2D canvas one at a time so the panel stays responsive. */
import { useSyncExternalStore } from "react";
import { FAMILIES } from "./ObjectStage";
import { buildShape } from "./runtime/geometry.js";
import { SHAPE_MAP } from "./shapes";

const SIZE = 112;
const urls = new Map<string, string>();
const listeners = new Set<() => void>();
const queue: string[] = [];
let busy = false;

/* a fixed three-quarter view */
const [ca, sa, cb, sb] = [Math.cos(0.5), Math.sin(0.5), Math.cos(-0.55), Math.sin(-0.55)];
function view(x: number, y: number, z: number): [number, number, number] {
  const x1 = x * cb + z * sb, z1 = -x * sb + z * cb;
  return [x1, y * ca - z1 * sa, y * sa + z1 * ca];
}

function draw(id: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  const def = SHAPE_MAP[id];
  if (!ctx || !def) return "";
  const data = buildShape(FAMILIES, def.spec());
  const faces: { z: number; light: number; rim: number; points: number[] }[] = [];
  let reach = 0;
  for (let at = 0; at < data.length; at += 27) {
    const points: number[] = [];
    let z = 0, nx = 0, ny = 0, nz = 0;
    for (let v = 0; v < 3; v++) {
      const i = at + v * 9;
      const p = view(data[i]!, data[i + 1]!, data[i + 2]!);
      const n = view(data[i + 3]!, data[i + 4]!, data[i + 5]!);
      points.push(p[0], -p[1]);
      z += p[2];
      nx += n[0] / 3;
      ny += n[1] / 3;
      nz += n[2] / 3;
      reach = Math.max(reach, Math.abs(p[0]), Math.abs(p[1]));
    }
    if (nz < -0.05) continue;
    const length = Math.hypot(nx, ny, nz) || 1;
    const light = Math.max(0, (-0.45 * nx + 0.65 * ny + 0.6 * nz) / length);
    faces.push({ z, light, rim: Math.pow(1 - Math.max(0, nz / length), 2), points });
  }
  faces.sort((a, b) => a.z - b.z);
  const scale = (SIZE * 0.42) / (reach || 1);
  ctx.translate(SIZE / 2, SIZE / 2);
  ctx.lineWidth = 0.7;
  for (const { light, rim, points } of faces) {
    const color = `rgb(${Math.round(48 + light * 172 + rim * 50)},${Math.round(40 + light * 152 + rim * 70)},${Math.round(82 + light * 173 + rim * 90)})`;
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0]! * scale, points[1]! * scale);
    ctx.lineTo(points[2]! * scale, points[3]! * scale);
    ctx.lineTo(points[4]! * scale, points[5]! * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  return canvas.toDataURL();
}

function pump(): void {
  const id = queue.shift();
  if (!id) {
    busy = false;
    return;
  }
  urls.set(id, draw(id));
  listeners.forEach((listener) => listener());
  window.setTimeout(pump, 0);
}

function request(id: string): void {
  if (urls.has(id) || queue.includes(id)) return;
  queue.push(id);
  if (!busy) {
    busy = true;
    window.setTimeout(pump, 0);
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useShapeThumb(id: string): string | undefined {
  return useSyncExternalStore(subscribe, () => {
    request(id);
    return urls.get(id);
  });
}
