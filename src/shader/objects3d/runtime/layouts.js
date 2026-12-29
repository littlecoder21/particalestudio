import { clamp } from "./math.js";

/* each layout returns [x, y, size, depth]; x, y and size are fractions of the stage */
export function fit(n, aspect) {
  return Math.min(0.5, aspect * 0.62) / Math.pow(n, 0.45);
}
export function layoutFree(o, i, n, t, aspect) {
  return [o.x, o.y, o.size * fit(n, aspect), 0];
}
export function layoutOrbit(o, i, n, t, aspect) {
  const a = (i / n) * Math.PI * 2 + t * 0.22;
  return [0.5 + Math.cos(a) * 0.33, 0.5 + Math.sin(a) * 0.22, o.size * fit(n + 2, aspect), Math.sin(a) * 1.1];
}
export function layoutRow(o, i, n, t, aspect) {
  return [(i + 0.5) / n, 0.5, o.size * Math.min(0.42, (aspect * 0.9) / n), 0];
}
export function layoutGrid(o, i, n, t, aspect) {
  const cols = clamp(Math.ceil(Math.sqrt(n * aspect)), 1, n), rows = Math.ceil(n / cols);
  const inRow = Math.min(cols, n - Math.floor(i / cols) * cols);
  return [0.5 + ((i % cols) - (inRow - 1) / 2) / cols, (Math.floor(i / cols) + 0.5) / rows, o.size * Math.min(0.62 / rows, (aspect * 0.66) / cols, 0.42), 0];
}
export function layoutTower(o, i, n, t, aspect) {
  return [0.5 + Math.sin(i * 1.9 + t * 0.7) * 0.035, 0.9 - ((i + 0.5) * 0.8) / n, o.size * Math.min(0.7 / n + 0.03, 0.34, aspect * 0.5), 0];
}
export function layoutDrop(o, i, n, t, aspect) {
  return [0.5, 0.5, o.size * fit(n + 1, aspect), 0];
}
