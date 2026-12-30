import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { blob, box, extrude, group, lathe, poly, tube } from "./runtime/geometry.js";
import { layoutDrop, layoutFree, layoutGrid, layoutOrbit, layoutRow, layoutTower } from "./runtime/layouts.js";
import { createStage } from "./runtime/stage.js";
import { paintText } from "./runtime/text.js";
import type { Families, Layout, RuntimeScene, Stage } from "./runtime/types";
import type { LayoutId } from "./scene";

export const FAMILIES = { box, lathe, poly, extrude, tube, blob, group } as unknown as Families;

const LAYOUT: Record<LayoutId, Layout> = {
  free: layoutFree, orbit: layoutOrbit, row: layoutRow, grid: layoutGrid, tower: layoutTower, drop: layoutDrop,
};

export interface ObjectStageHandle {
  kick: () => void;
  canvas: () => HTMLCanvasElement | null;
  snapshot: (width: number, height: number, type: string) => Promise<Blob | null>;
  lock: (value: boolean) => void;
}

interface ObjectStageProps {
  scene: RuntimeScene | null;
  layout: LayoutId;
  active: boolean;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
}

/** The live preview. It runs the very same stage that exports ship, so what you see is what you get. */
const ObjectStage = forwardRef<ObjectStageHandle, ObjectStageProps>(function ObjectStage(
  { scene, layout, active, onSelect, onMove },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const live = useRef({ layout, onSelect, onMove });
  live.current = { layout, onSelect, onMove };
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stage = createStage(canvas, {
      build: FAMILIES,
      layout: (...args) => LAYOUT[live.current.layout](...args),
      text: paintText,
      onSelect: (id) => live.current.onSelect(id),
      onMove: (id, x, y) => live.current.onMove(id, x, y),
      onError: setError,
    });
    if (!stage) {
      setSupported(false);
      return;
    }
    stageRef.current = stage;
    return () => {
      stage.destroy();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (scene) stageRef.current?.set(scene);
  }, [scene]);

  useEffect(() => {
    stageRef.current?.setActive(active);
  }, [active]);

  useImperativeHandle(ref, () => ({
    kick: () => stageRef.current?.kick(),
    canvas: () => canvasRef.current,
    snapshot: (width, height, type) => stageRef.current?.snapshot(width, height, type) ?? Promise.resolve(null),
    lock: (value) => stageRef.current?.lock(value),
  }), []);

  return (
    <div className={`object-stage ${active ? "" : "off"}`}>
      <canvas ref={canvasRef} aria-label="3D objects preview. Drag to throw, tap to spin." />
      {error && (
        <pre className="shader-error" role="alert">
          {error.slice(0, 500)}
        </pre>
      )}
      {!supported && (
        <div className="shader-unsupported">
          <b>WebGL2 isn’t available</b>
          <span>The 3D builder needs a browser with WebGL2 enabled.</span>
        </div>
      )}
    </div>
  );
});

export default ObjectStage;
