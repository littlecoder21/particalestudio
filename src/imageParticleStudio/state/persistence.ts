/**
 * Persistence. The whole project (including the image data URLs) is saved to IndexedDB, because localStorage's few
 * megabytes are not enough for photos. Custom presets are tiny and live in localStorage. Both are optional: when storage
 * is unavailable (private windows, quota) the studio keeps working and simply does not remember.
 */
import { normalizeProject, serializeProject } from "../core/project";
import type { ImageProject } from "../core/types";
import { customPreset } from "../presets/applyPreset";
import type { Preset } from "../presets/presetTypes";

/** Minimal async key-value interface so persistence can be tested without a browser. */
export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export class MemoryKV implements KeyValueStore {
  readonly map = new Map<string, string>();
  async get(key: string): Promise<string | undefined> { return this.map.get(key); }
  async set(key: string, value: string): Promise<void> { this.map.set(key, value); }
  async delete(key: string): Promise<void> { this.map.delete(key); }
}

const DB_NAME = "image-particle-studio";
const STORE = "kv";

export class IndexedDbKV implements KeyValueStore {
  private db: Promise<IDBDatabase> | null = null;

  private open(): Promise<IDBDatabase> {
    if (!this.db) {
      this.db = new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB is not available")); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { req.result.createObjectStore(STORE); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IndexedDB failed"));
      });
    }
    return this.db;
  }

  private async run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
    });
  }

  async get(key: string): Promise<string | undefined> {
    const v = await this.run("readonly", (s) => s.get(key));
    return typeof v === "string" ? v : undefined;
  }
  async set(key: string, value: string): Promise<void> { await this.run("readwrite", (s) => s.put(value, key)); }
  async delete(key: string): Promise<void> { await this.run("readwrite", (s) => s.delete(key)); }
}

export const PROJECT_KEY = "image-studio-project";

export async function saveProject(kv: KeyValueStore, project: ImageProject): Promise<void> {
  await kv.set(PROJECT_KEY, serializeProject(project));
}

/** The last saved project, or null when there is none or it cannot be read. Always normalised, so a damaged save cannot crash the studio. */
export async function loadSavedProject(kv: KeyValueStore): Promise<ImageProject | null> {
  try {
    const text = await kv.get(PROJECT_KEY);
    if (!text) return null;
    return normalizeProject(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Debounced saver: call `schedule(project)` on every change; only the latest project is written, `delay` ms after the last call. */
export class AutoSaver {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: ImageProject | null = null;
  lastError: unknown = null;
  saves = 0;

  constructor(private readonly kv: KeyValueStore, private readonly delay = 900) {}

  schedule(project: ImageProject): void {
    this.pending = project;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush(); }, this.delay);
  }

  async flush(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const project = this.pending;
    if (!project) return;
    this.pending = null;
    try {
      await saveProject(this.kv, project);
      this.saves++;
      this.lastError = null;
    } catch (error) {
      this.lastError = error;
    }
  }

  dispose(): void { if (this.timer) clearTimeout(this.timer); this.timer = null; this.pending = null; }
}

/* ───────────────────────────── custom presets & UI preferences ───────────────────────────── */

export interface SyncStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }

export const CUSTOM_PRESETS_KEY = "image-studio-custom-presets";
export const PREFS_KEY = "image-studio-prefs";

export function loadCustomPresets(storage: SyncStorage | null): Preset[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    const out: Preset[] = [];
    for (const item of list) {
      if (item === null || typeof item !== "object") continue;
      const p = item as Partial<Preset>;
      if (typeof p.id !== "string" || typeof p.name !== "string" || typeof p.patch !== "object" || p.patch === null) continue;
      out.push({
        id: p.id, name: p.name.slice(0, 60), category: "Custom", description: typeof p.description === "string" ? p.description.slice(0, 200) : "Saved preset",
        swatch: Array.isArray(p.swatch) && p.swatch.length === 2 ? [String(p.swatch[0]), String(p.swatch[1])] : ["#5ad7ff", "#9a7bff"], patch: p.patch, custom: true,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomPresets(storage: SyncStorage | null, presets: Preset[]): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets.filter((p) => p.custom)));
    return true;
  } catch {
    return false;
  }
}

/** Captures the active layer's current look as a new user preset (kept separate so the UI and the tests share it). */
export function addCustomPreset(list: Preset[], project: ImageProject, name: string): Preset[] {
  const clean = name.trim().slice(0, 60) || "My preset";
  return [...list, customPreset(project, clean)];
}

export interface StudioPrefs {
  tab: string;
  showHud: boolean;
  showGizmos: boolean;
  timelineOpen: boolean;
  tool: "interact" | "camera";
}

export const DEFAULT_PREFS: StudioPrefs = { tab: "source", showHud: true, showGizmos: true, timelineOpen: true, tool: "interact" };

export function loadPrefs(storage: SyncStorage | null): StudioPrefs {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<StudioPrefs>;
    return {
      tab: typeof p.tab === "string" ? p.tab : DEFAULT_PREFS.tab,
      showHud: typeof p.showHud === "boolean" ? p.showHud : DEFAULT_PREFS.showHud,
      showGizmos: typeof p.showGizmos === "boolean" ? p.showGizmos : DEFAULT_PREFS.showGizmos,
      timelineOpen: typeof p.timelineOpen === "boolean" ? p.timelineOpen : DEFAULT_PREFS.timelineOpen,
      tool: p.tool === "camera" ? "camera" : "interact",
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(storage: SyncStorage | null, prefs: StudioPrefs): void {
  try { storage?.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}
