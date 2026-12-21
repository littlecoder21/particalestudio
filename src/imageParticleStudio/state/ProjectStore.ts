/**
 * ProjectStore: the single mutable owner of the current ImageProject.
 *
 * Projects are immutable values. Every edit produces a new project that shares all untouched subtrees with the previous
 * one (so a 4 MB image data URL is never copied while a slider moves) and the history is just a list of references.
 * Consecutive edits with the same coalescing key inside a short window (one slider drag) collapse into one undo step.
 */
import type { ImageProject, Layer } from "../core/types";

export type Listener = () => void;

/** Returns a copy of `root` with `path` ("a.b.0.c") replaced; objects and arrays on the way are copied, the rest is shared. */
export function setIn<T>(root: T, path: string | string[], value: unknown): T {
  const parts = typeof path === "string" ? path.split(".") : path;
  if (parts.length === 0) return value as T;
  const [head, ...rest] = parts;
  if (Array.isArray(root)) {
    const i = Number(head);
    if (!Number.isInteger(i) || i < 0 || i >= root.length) return root;
    const copy = root.slice();
    copy[i] = setIn(root[i], rest, value);
    return copy as unknown as T;
  }
  if (root === null || typeof root !== "object") return root;
  const record = root as Record<string, unknown>;
  if (!(head in record) && rest.length > 0) return root;
  const prev = record[head];
  const next = setIn(prev, rest, value);
  if (next === prev && rest.length > 0) return root;
  if (next === prev && Object.is(prev, value)) return root;
  return { ...record, [head]: next } as T;
}

/** Reads `path` ("a.b.0.c") from an object; undefined when any step is missing. */
export function getIn(root: unknown, path: string): unknown {
  let node: unknown = root;
  for (const part of path.split(".")) {
    if (node === null || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

export interface StoreOptions {
  limit?: number;
  /** Edits with the same key closer together than this are one undo step. */
  coalesceMs?: number;
  now?: () => number;
}

export class ProjectStore {
  private current: ImageProject;
  private past: ImageProject[] = [];
  private future: ImageProject[] = [];
  private listeners = new Set<Listener>();
  private lastKey = "";
  private lastAt = 0;
  private version = 0;
  private readonly limit: number;
  private readonly coalesceMs: number;
  private readonly now: () => number;

  constructor(project: ImageProject, options: StoreOptions = {}) {
    this.current = project;
    this.limit = options.limit ?? 100;
    this.coalesceMs = options.coalesceMs ?? 700;
    this.now = options.now ?? (() => Date.now());
  }

  /** Arrow functions so they can be handed straight to useSyncExternalStore. */
  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  getSnapshot = (): ImageProject => this.current;

  get project(): ImageProject { return this.current; }
  get revision(): number { return this.version; }
  get canUndo(): boolean { return this.past.length > 0; }
  get canRedo(): boolean { return this.future.length > 0; }
  get undoDepth(): number { return this.past.length; }

  private emit(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }

  /**
   * Replaces the project. `key` groups a burst of edits into one undo step; `history: false` skips the undo stack entirely
   * (used for values committed back by the runtime, which are already represented by an earlier step).
   */
  set(next: ImageProject, options: { key?: string; history?: boolean } = {}): void {
    if (next === this.current) return;
    const t = this.now();
    const key = options.key ?? "";
    if (options.history === false) {
      this.current = next;
      this.emit();
      return;
    }
    const merge = key !== "" && key === this.lastKey && t - this.lastAt < this.coalesceMs && this.past.length > 0;
    if (!merge) {
      this.past.push(this.current);
      if (this.past.length > this.limit) this.past.shift();
    }
    this.future = [];
    this.current = next;
    this.lastKey = key;
    this.lastAt = t;
    this.emit();
  }

  update(fn: (project: ImageProject) => ImageProject, options: { key?: string; history?: boolean } = {}): void {
    this.set(fn(this.current), options);
  }

  updateLayer(id: string, fn: (layer: Layer) => Layer, options: { key?: string; history?: boolean } = {}): void {
    const index = this.current.layers.findIndex((l) => l.id === id);
    if (index < 0) return;
    const layer = this.current.layers[index];
    const next = fn(layer);
    if (next === layer) return;
    const layers = this.current.layers.slice();
    layers[index] = next;
    this.set({ ...this.current, layers }, options);
  }

  /** Sets a value inside the project by path ("camera.fov", "environment.dispersion.angle"). */
  setValue(path: string, value: unknown, key?: string): void {
    this.set(setIn(this.current, path, value), { key: key ?? `v:${path}` });
  }

  /** Sets a value inside a layer by path relative to the layer ("appearance.size"). */
  setLayerValue(layerId: string, rel: string, value: unknown, key?: string): void {
    this.updateLayer(layerId, (l) => setIn(l, rel, value), { key: key ?? `l:${layerId}:${rel}` });
  }

  undo(): boolean {
    const previous = this.past.pop();
    if (!previous) return false;
    this.future.push(this.current);
    this.current = previous;
    this.lastKey = "";
    this.emit();
    return true;
  }

  redo(): boolean {
    const next = this.future.pop();
    if (!next) return false;
    this.past.push(this.current);
    this.current = next;
    this.lastKey = "";
    this.emit();
    return true;
  }

  /** Starts over with a different project (open file, new project) and forgets the history. */
  reset(project: ImageProject): void {
    this.current = project;
    this.past = [];
    this.future = [];
    this.lastKey = "";
    this.emit();
  }

  /** Ends the current coalescing burst: the next edit becomes a new undo step. */
  breakCoalescing(): void { this.lastKey = ""; }
}
