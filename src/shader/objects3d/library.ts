/** Things the user saved for later: object looks, lighting set-ups and whole scenes. Plain JSON in this browser. */
import { cleanLights } from "./lights";
import type { ParamValues } from "./params";
import { newId, readScene, type ObjectItem, type ObjectScene } from "./scene";

export interface SavedLook { id: string; name: string; item: ObjectItem }
export interface SavedLights { id: string; name: string; values: ParamValues }
export interface SavedScene { id: string; name: string; scene: ObjectScene }
export interface Library { looks: SavedLook[]; lights: SavedLights[]; scenes: SavedScene[] }

export const LIBRARY_LIMIT = 40;
export const emptyLibrary = (): Library => ({ looks: [], lights: [], scenes: [] });

/** Which parts of a saved look to put on an object. */
export const LOOK_PARTS = [["all", "Everything"], ["shape", "Shape"], ["mods", "Modifiers"], ["material", "Material"]] as const;
export type LookPart = (typeof LOOK_PARTS)[number][0];

const KEYS: Record<LookPart, (keyof ObjectItem)[]> = {
  shape: ["shape", "geo"],
  mods: ["mods"],
  material: ["material", "tint", "params", "surface", "skin", "mapping", "mix", "skinScale", "tex"],
  all: ["shape", "geo", "mods", "material", "tint", "params", "surface", "skin", "mapping", "mix", "skinScale", "tex", "size"],
};

/** A copy that shares nothing with what it came from. */
export const copyOf = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The object wearing the chosen part of the look; where it sits and what it is called stay its own. */
export function wearLook(object: ObjectItem, look: ObjectItem, part: LookPart): ObjectItem {
  const source = copyOf(look);
  return { ...object, ...Object.fromEntries(KEYS[part].map((key) => [key, source[key]])) };
}

const named = <T,>(list: unknown, read: (entry: Record<string, unknown>) => T | null): (T & { id: string; name: string })[] =>
  (Array.isArray(list) ? list.slice(0, LIBRARY_LIMIT) : []).flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object") return [];
    const raw = entry as Record<string, unknown>;
    const rest = read(raw);
    if (!rest) return [];
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 40) : "Untitled";
    return [{ ...rest, id: typeof raw.id === "string" ? raw.id : newId(), name }];
  });

export function readLibrary(value: unknown): Library {
  if (!value || typeof value !== "object") return emptyLibrary();
  const raw = value as Partial<Record<keyof Library, unknown>>;
  return {
    looks: named(raw.looks, (e) => {
      const item = readScene({ objects: [e.item] }).objects[0];
      return item ? { item } : null;
    }),
    lights: named(raw.lights, (e) => ({ values: cleanLights(e.values) })),
    scenes: named(raw.scenes, (e) => {
      const scene = e.scene as Partial<ObjectScene> | undefined;
      return scene && Array.isArray(scene.objects) ? { scene: readScene(scene) } : null;
    }),
  };
}
