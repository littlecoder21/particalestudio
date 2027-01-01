import { useCallback, useEffect, useState } from "react";
import { record, redo, startHistory, undo, type History } from "./history";
import { copyOf } from "./library";
import {
  MAX_OBJECTS, applyMaterial, defaultScene, makeObject, newId, readScene, shuffleScene,
  type ObjectItem, type ObjectScene,
} from "./scene";
import { MATERIALS } from "./materials";
import { SHAPES } from "./shapes";
import { canFollow, editPose, moveSpots } from "./transform";

const STORAGE_KEY = "particle-studio-3d-scene";
/** spacing of the drag grid across the stage, and of position sliders in world units */
const STAGE_GRID = 12;
const WORLD_GRID = 0.25;

function load(): ObjectScene {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? readScene(JSON.parse(raw)) : defaultScene();
  } catch {
    return defaultScene();
  }
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;
const toGrid = (v: number, step: number): number => Math.round(v / step) * step;

export type Align = "row" | "column" | "spread-x" | "spread-y";

/** The builder's state: the scene, the selected object and every edit the panel can make. It saves itself. */
export function useObjectScene() {
  const [scene, setScene] = useState<ObjectScene>(load);
  const [selectedId, setSelectedId] = useState<string>(() => scene.objects[0]?.id ?? "");
  const [history, setHistory] = useState<History<ObjectScene>>(() => startHistory(scene));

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

  /* a drag or a slider sweep is one undo step: the scene is recorded once it has stopped changing */
  useEffect(() => {
    const timer = window.setTimeout(() => setHistory((h) => record(h, scene)), 400);
    return () => window.clearTimeout(timer);
  }, [scene]);

  const travel = (step: typeof undo<ObjectScene>) => {
    const next = step(record(history, scene));
    setHistory(next);
    setScene(next.present);
  };

  const selected: ObjectItem | null = scene.objects.find((o) => o.id === selectedId) ?? scene.objects[0] ?? null;
  const current = selected?.id ?? "";

  const patchScene = useCallback((patch: Partial<ObjectScene>) => setScene((s) => ({ ...s, ...patch })), []);

  /** every change to an object's look or place goes through here, so a lock holds against all of them */
  const edit = useCallback((change: (item: ObjectItem, all: ObjectItem[]) => ObjectItem) => {
    setScene((s) => ({ ...s, objects: s.objects.map((o) => (o.id === current && !o.locked ? change(o, s.objects) : o)) }));
  }, [current]);

  const patchSelected = useCallback((patch: Partial<ObjectItem>) => edit((o) => ({ ...o, ...patch })), [edit]);
  const setMaterial = useCallback((material: string) => edit((o) => applyMaterial(o, material)), [edit]);

  /** name, visibility and the lock itself can change on a locked object */
  const flag = useCallback((id: string, patch: Partial<Pick<ObjectItem, "name" | "hidden" | "locked">>) => {
    setScene((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
  }, []);

  const move = useCallback((id: string, x: number, y: number) => {
    setScene((s) => {
      const at = (v: number) => (s.snap ? toGrid(v, 1 / STAGE_GRID) : v);
      if (s.objects.find((o) => o.id === id)?.locked) return s;
      return { ...s, objects: moveSpots(s.objects, new Map([[id, { x: at(x), y: at(y) }]])) };
    });
  }, []);

  const setPose = (id: string, value: number | boolean | string) => {
    const landed = scene.snap && id.startsWith("pos") && typeof value === "number" ? toGrid(value, WORLD_GRID) : value;
    edit((o) => ({ ...o, pose: editPose(o.pose, id, landed) }));
  };

  const setParent = (parent: string) => edit((o, all) => (canFollow(all, o.id, parent) ? { ...o, parent } : o));

  const resetTransform = () => edit((o) => ({ ...o, pose: {}, size: 1 }));

  /** lines the free-layout positions up; locked and hidden objects stay, followers travel with their parent */
  const align = (kind: Align) => {
    setScene((s) => {
      const axis = kind === "row" || kind === "spread-y" ? "y" : "x";
      const free = s.objects.filter((o) => !o.locked && !o.hidden && !o.parent).sort((a, b) => a[axis] - b[axis]);
      const offset = axis === "x" ? "posX" : "posY";
      const spread = kind.startsWith("spread") && free.length > 1;
      const spots = new Map(free.map((o, rank) => [o.id, { x: o.x, y: o.y, [axis]: spread ? 0.12 + (rank * 0.76) / (free.length - 1) : 0.5 }]));
      /* an offset on that axis would undo the line, so it goes */
      const objects = moveSpots(s.objects, spots).map((o) => {
        if (!spots.has(o.id)) return o;
        const { [offset]: _dropped, ...pose } = o.pose;
        return { ...o, pose };
      });
      return { ...s, objects };
    });
  };

  const add = () => {
    if (scene.objects.length >= MAX_OBJECTS) return false;
    const item = makeObject(pick(SHAPES).id, pick(MATERIALS).id, { x: 0.2 + Math.random() * 0.6, y: 0.2 + Math.random() * 0.6 });
    setScene((s) => ({ ...s, objects: [...s.objects, item] }));
    setSelectedId(item.id);
    return true;
  };

  const duplicate = () => {
    if (!selected || scene.objects.length >= MAX_OBJECTS) return false;
    const copy: ObjectItem = {
      ...copyOf(selected),
      id: newId(),
      name: selected.name && `${selected.name} copy`.slice(0, 40),
      hidden: false,
      locked: false,
      x: Math.min(0.92, selected.x + 0.12),
      y: Math.min(0.9, selected.y + 0.1),
    };
    setScene((s) => ({ ...s, objects: [...s.objects, copy] }));
    setSelectedId(copy.id);
    return true;
  };

  const remove = () => {
    if (!selected || selected.locked) return;
    const gone = selected.id;
    const rest = scene.objects.filter((o) => o.id !== gone);
    setScene((s) => ({ ...s, objects: s.objects.filter((o) => o.id !== gone).map((o) => (o.parent === gone ? { ...o, parent: "" } : o)) }));
    setSelectedId(rest[rest.length - 1]?.id ?? "");
  };

  const shuffle = () => setScene(shuffleScene);

  /** replaces the whole scene, e.g. from a saved file */
  const loadScene = (next: ObjectScene) => {
    setScene(next);
    setSelectedId(next.objects[0]?.id ?? "");
  };

  const reset = () => loadScene(defaultScene());

  return {
    scene, selected, select: setSelectedId, patchScene, patchSelected, setMaterial, flag, move, setPose, setParent, resetTransform, align,
    add, duplicate, remove, shuffle, loadScene, reset,
    undo: () => travel(undo),
    redo: () => travel(redo),
    canUndo: history.past.length > 0 || scene !== history.present,
    canRedo: history.future.length > 0 && scene === history.present,
  };
}

export type ObjectSceneApi = ReturnType<typeof useObjectScene>;
