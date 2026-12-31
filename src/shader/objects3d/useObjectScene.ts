import { useCallback, useEffect, useState } from "react";
import {
  MAX_OBJECTS, applyMaterial, defaultScene, makeObject, newId, readScene, shuffleScene,
  type ObjectItem, type ObjectScene,
} from "./scene";
import { MATERIALS } from "./materials";
import { SHAPES } from "./shapes";

const STORAGE_KEY = "particle-studio-3d-scene";

function load(): ObjectScene {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? readScene(JSON.parse(raw)) : defaultScene();
  } catch {
    return defaultScene();
  }
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** The builder's state: the scene, the selected object and every edit the panel can make. It saves itself. */
export function useObjectScene() {
  const [scene, setScene] = useState<ObjectScene>(load);
  const [selectedId, setSelectedId] = useState<string>(() => scene.objects[0]?.id ?? "");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(scene));
      } catch {
        /* storage can be full or unavailable; the scene still works for this visit */
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [scene]);

  const selected: ObjectItem | null = scene.objects.find((o) => o.id === selectedId) ?? scene.objects[0] ?? null;
  const current = selected?.id ?? "";

  const patchScene = useCallback((patch: Partial<ObjectScene>) => setScene((s) => ({ ...s, ...patch })), []);

  const edit = useCallback((change: (item: ObjectItem) => ObjectItem) => {
    setScene((s) => ({ ...s, objects: s.objects.map((o) => (o.id === current ? change(o) : o)) }));
  }, [current]);

  const patchSelected = useCallback((patch: Partial<ObjectItem>) => edit((o) => ({ ...o, ...patch })), [edit]);
  const setMaterial = useCallback((material: string) => edit((o) => applyMaterial(o, material)), [edit]);

  const move = useCallback((id: string, x: number, y: number) => {
    setScene((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, x, y } : o)) }));
  }, []);

  const add = () => {
    if (scene.objects.length >= MAX_OBJECTS) return false;
    const item = makeObject(pick(SHAPES).id, pick(MATERIALS).id, { x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6 });
    setScene((s) => ({ ...s, objects: [...s.objects, item] }));
    setSelectedId(item.id);
    return true;
  };

  const duplicate = () => {
    if (!selected || scene.objects.length >= MAX_OBJECTS) return false;
    const copy: ObjectItem = { ...selected, id: newId(), geo: { ...selected.geo }, mods: selected.mods.map((m) => ({ ...m, values: { ...m.values } })), params: [...selected.params], surface: { ...selected.surface }, tex: { ...selected.tex }, x: Math.min(0.92, selected.x + 0.12), y: Math.min(0.9, selected.y + 0.1) };
    setScene((s) => ({ ...s, objects: [...s.objects, copy] }));
    setSelectedId(copy.id);
    return true;
  };

  const remove = () => {
    if (!selected) return;
    const rest = scene.objects.filter((o) => o.id !== selected.id);
    setScene((s) => ({ ...s, objects: s.objects.filter((o) => o.id !== selected.id) }));
    setSelectedId(rest[rest.length - 1]?.id ?? "");
  };

  const shuffle = () => setScene(shuffleScene);

  /** replaces the whole scene, e.g. from a saved file */
  const loadScene = (next: ObjectScene) => {
    setScene(next);
    setSelectedId(next.objects[0]?.id ?? "");
  };

  const reset = () => loadScene(defaultScene());

  return { scene, selected, select: setSelectedId, patchScene, patchSelected, setMaterial, move, add, duplicate, remove, shuffle, loadScene, reset };
}

export type ObjectSceneApi = ReturnType<typeof useObjectScene>;
