/**
 * Applies an animation overlay to a project without touching the project: the result shares every untouched object
 * with the original and copies only the branches an animated value lives in (copy-on-write). Cost is proportional to the
 * number of animated parameters, so a project with no animation is returned as is.
 */
import type { Overlay } from "./AnimationMixer";
import type { ImageProject } from "../core/types";

type Node = Record<string | number, unknown>;

function cow(parent: Node, key: string | number, cloned: Set<object>): Node | undefined {
  const child = parent[key];
  if (child === null || typeof child !== "object") return undefined;
  if (cloned.has(child as object)) return child as Node;
  const copy = (Array.isArray(child) ? child.slice() : { ...(child as object) }) as Node;
  cloned.add(copy);
  parent[key] = copy;
  return copy;
}

function write(node: Node, parts: string[], from: number, value: number, cloned: Set<object>): boolean {
  let cur: Node = node;
  for (let i = from; i < parts.length - 1; i++) {
    const next = cow(cur, parts[i], cloned);
    if (!next) return false;
    cur = next;
  }
  const last = parts[parts.length - 1];
  if (typeof cur[last] !== "number") return false;
  cur[last] = value;
  return true;
}

export function applyOverlay(project: ImageProject, overlay: Overlay): ImageProject {
  if (overlay.size === 0) return project;
  const root = { ...project } as unknown as Node;
  const cloned = new Set<object>([root]);
  for (const [path, value] of overlay.values) {
    const parts = path.split(".");
    if (parts[0] === "layer" && parts.length >= 3) {
      const layers = cow(root, "layers", cloned);
      if (!layers) continue;
      const index = (layers as unknown as { id: string }[]).findIndex((l) => l.id === parts[1]);
      if (index < 0) continue;
      const layer = cow(layers, index, cloned);
      if (!layer) continue;
      if (parts[2] === "deformer" && parts.length >= 5) {
        const list = cow(layer, "deformers", cloned);
        if (!list) continue;
        const di = (list as unknown as { id: string }[]).findIndex((d) => d.id === parts[3]);
        if (di < 0) continue;
        const deformer = cow(list, di, cloned);
        if (deformer) write(deformer, parts, 4, value, cloned);
      } else {
        write(layer, parts, 2, value, cloned);
      }
    } else if (parts[0] === "force" && parts.length >= 3) {
      const list = cow(root, "forces", cloned);
      if (!list) continue;
      const fi = (list as unknown as { id: string }[]).findIndex((f) => f.id === parts[1]);
      if (fi < 0) continue;
      const force = cow(list, fi, cloned);
      if (force) write(force, parts, 2, value, cloned);
    } else {
      write(root, parts, 0, value, cloned);
    }
  }
  return root as unknown as ImageProject;
}
