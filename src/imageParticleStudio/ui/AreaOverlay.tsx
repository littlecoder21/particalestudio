/**
 * The on-picture area editor. While an area is being edited, a canvas over the viewport shows what it selects as a screen of
 * dots lying on the picture, and takes the pointer: drag the edge or the knob of a side, drag or resize a circle, or paint.
 * Everything goes through the live camera and the layer's transform, so it stays on the picture in 3D too.
 */
import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { applyOverlay } from "../animation/applyOverlay";
import { areaWeight, decodePaint, encodePaint, paintDab, samplePaint, sideCoordinate, sideEdge } from "../core/area";
import { wrapAngle } from "../core/emitter";
import type { AreaMask } from "../core/types";
import { writeArea } from "./AreaControls";
import { useStudio } from "./context";
import type { AreaTarget } from "./context";

type Pt = [number, number];

interface Frame {
  aspect: number;
  /** The area as it is animated right now. */
  area: AreaMask;
  /** Image point (u to the right, v down, 0..1) → CSS pixels on the overlay. */
  toScreen: (u: number, v: number) => Pt;
  toImage: (clientX: number, clientY: number) => Pt | null;
}

type Drag =
  | { kind: "paint"; id: number; grid: Uint8Array; last: Pt; erase: boolean }
  | { kind: "move"; id: number; du: number; dv: number }
  | { kind: "resize" | "coverage" | "rotate"; id: number };

/** Highlight dots along the longer side of the picture. */
const DOTS = 60;
const ACCENT = "#5ad7ff";
const INK = "#04202b";

const HINTS: Record<AreaMask["shape"], string> = {
  all: "",
  side: "Drag to move the edge. Drag the round knob to turn the side.",
  circle: "Drag the circle to move it, or drag its ring to resize.",
  paint: "Paint over the part that should turn to dust.",
};

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const round = (v: number): number => Math.round(v * 1000) / 1000;
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The knob of a "one side" area: on the edge of the picture the area comes from. */
function sideKnob(angle: number, aspect: number): Pt {
  const du = Math.cos(angle) / (2 * aspect), dv = -Math.sin(angle) / 2;
  const k = 0.45 / Math.max(Math.abs(du), Math.abs(dv), 1e-6);
  return [0.5 + du * k, 0.5 + dv * k];
}

/** The two points where the boundary of a "one side" area crosses the picture's frame. */
function sideLine(a: AreaMask, aspect: number): [Pt, Pt] | null {
  const dx = Math.cos(a.angle), dy = Math.sin(a.angle);
  const reach = Math.max(0.2, Math.abs(aspect * dx) + Math.abs(dy));
  const A = 2 * aspect * dx, B = -2 * dy, C = dy - aspect * dx - (sideEdge(a).edge - 0.5) * 2 * reach; // A·u + B·v + C = 0
  const hits: Pt[] = [];
  for (const u of [0, 1]) if (Math.abs(B) > 1e-6) { const v = -(A * u + C) / B; if (v >= 0 && v <= 1) hits.push([u, v]); }
  for (const v of [0, 1]) if (Math.abs(A) > 1e-6) { const u = -(B * v + C) / A; if (u >= 0 && u <= 1) hits.push([u, v]); }
  let best: [Pt, Pt] | null = null, far = 1e-3;
  for (const p of hits) for (const q of hits) { const d = dist(p, q); if (d > far) { far = d; best = [p, q]; } }
  return best;
}

/** `barHost` is a slot above the viewport: the tools sit there so they never cover the part of the picture being chosen. */
export function AreaOverlay({ barHost }: { barHost: HTMLElement | null }) {
  const { areaEdit, setAreaEdit, layer, project, prefs } = useStudio();
  const area = areaEdit === "emitter" ? layer?.emitter.area : areaEdit === "dispersion" ? project.environment.dispersion.area : undefined;
  // Leaving the tab, switching the effect off or going back to "whole picture" ends the edit.
  const stale = areaEdit !== null && (!layer || !area || area.shape === "all"
    || prefs.tab !== (areaEdit === "emitter" ? "emission" : "environment")
    || (areaEdit === "emitter" && !layer.emitter.enabled));
  useEffect(() => { if (stale) setAreaEdit(null); }, [stale, setAreaEdit]);
  if (areaEdit === null || stale || !layer || !area) return null;
  return <AreaEditor key={`${areaEdit}:${layer.id}`} target={areaEdit} layerId={layer.id} area={area} barHost={barHost} />;
}

function AreaEditor({ target, layerId, area, barHost }: { target: AreaTarget; layerId: string; area: AreaMask; barHost: HTMLElement | null }) {
  const { store, runtime, setAreaEdit } = useStudio();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [erase, setErase] = useState(false);
  const [brush, setBrush] = useState(0.08);
  const drag = useRef<Drag | null>(null);
  const cursor = useRef<Pt | null>(null);
  const strokes = useRef(0);
  const undoStarted = useRef(false);
  const timer = useRef<number>();
  const tool = useRef({ brush, erase });
  tool.current = { brush, erase };

  /** Where the picture is on screen at this moment. */
  const frame = (): Frame | null => {
    const rt = runtime(), el = canvas.current;
    if (!rt || !el) return null;
    const aspect = rt.renderer.layerAspect(layerId);
    if (!aspect) return null;
    const eff = applyOverlay(store.project, rt.mixer.overlay);
    const layer = eff.layers.find((l) => l.id === layerId);
    if (!layer) return null;
    const t = layer.transform, cam = rt.rig.cam;
    const w = el.clientWidth, h = el.clientHeight;
    const c = Math.cos(t.rotation), s = Math.sin(t.rotation);
    const fx = t.flipX ? -1 : 1, fy = t.flipY ? -1 : 1;
    const out: [number, number, number] = [0, 0, 0];
    return {
      aspect,
      area: target === "emitter" ? layer.emitter.area : eff.environment.dispersion.area,
      toScreen(u, v) {
        const x = (u - 0.5) * 2 * aspect * fx, y = (1 - 2 * v) * fy;
        cam.project((c * x - s * y) * t.scale + t.x, (s * x + c * y) * t.scale + t.y, t.z, out);
        return [(out[0] * 0.5 + 0.5) * w, (0.5 - out[1] * 0.5) * h];
      },
      toImage(clientX, clientY) {
        const box = el.getBoundingClientRect();
        const { o, d } = cam.ray(((clientX - box.left) / Math.max(1, box.width)) * 2 - 1, 1 - ((clientY - box.top) / Math.max(1, box.height)) * 2);
        if (Math.abs(d[2]) < 1e-6 || Math.abs(t.scale) < 1e-6) return null;
        const k = (t.z - o[2]) / d[2];
        const qx = (o[0] + d[0] * k - t.x) / t.scale, qy = (o[1] + d[1] * k - t.y) / t.scale;
        return [((c * qx + s * qy) * fx) / (2 * aspect) + 0.5, 0.5 - ((c * qy - s * qx) * fy) / 2];
      },
    };
  };

  const stored = (): AreaMask | undefined => (target === "emitter"
    ? store.project.layers.find((l) => l.id === layerId)?.emitter.area
    : store.project.environment.dispersion.area);

  /** The first change of a gesture makes the undo step; the rest of the drag belongs to it. */
  const write = (patch: Partial<AreaMask>): void => {
    const before = store.revision;
    writeArea(store, target, layerId, patch, undoStarted.current ? { history: false } : { key: `area:${target}` });
    if (store.revision !== before) undoStarted.current = true;
  };

  /** Painting is shown at once from the working grid and saved a few times a second. */
  const flush = (): void => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const d = drag.current;
    if (d?.kind !== "paint") return;
    const paint = encodePaint(d.grid);
    if (paint !== stored()?.paint) write({ paint });
  };
  const schedule = (): void => { if (timer.current === undefined) timer.current = window.setTimeout(flush, 90); };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAreaEdit(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setAreaEdit]);

  /* ───────────────────────────── drawing ───────────────────────────── */

  useEffect(() => {
    let raf = 0, drawn = "", maskKey = "", maskPaint = "";
    let dots: [number, number, number][] = [];
    let rows = DOTS;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const el = canvas.current, f = frame();
      const g = el?.getContext("2d");
      if (!el || !g || !f) return;
      const a = f.area, d = drag.current;
      const w = el.clientWidth, h = el.clientHeight;
      const corners = [f.toScreen(0, 0), f.toScreen(1, 0), f.toScreen(1, 1), f.toScreen(0, 1)];

      // What is selected only changes with the area; where it is on screen changes with the camera.
      const key = `${a.shape}|${a.angle}|${a.coverage}|${a.x}|${a.y}|${a.radius}|${a.softness}|${a.invert}|${f.aspect}|${d?.kind === "paint" ? strokes.current : "-"}`;
      if (key !== maskKey || a.paint !== maskPaint) {
        maskKey = key;
        maskPaint = a.paint;
        const live = d?.kind === "paint" ? d.grid : null;
        const nx = Math.max(8, Math.round(f.aspect >= 1 ? DOTS : DOTS * f.aspect));
        rows = Math.max(8, Math.round(f.aspect >= 1 ? DOTS / f.aspect : DOTS));
        dots = [];
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < nx; i++) {
            const u = (i + 0.5) / nx, v = (j + 0.5) / rows;
            const raw = live ? samplePaint(live, u, v) : 0;
            const weight = live ? (a.invert ? 1 - raw : raw) : areaWeight(a, u, v, f.aspect);
            if (weight > 0.04) dots.push([u, v, weight]);
          }
        }
        drawn = "";
      }
      const state = `${w}x${h}|${corners.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(";")}|${cursor.current?.join(",")}|${tool.current.brush}|${tool.current.erase}`;
      if (state === drawn) return;
      drawn = state;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) { el.width = Math.round(w * dpr); el.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);

      const line = (points: Pt[], closed: boolean, color: string, dash: number[] = []) => {
        g.beginPath();
        points.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
        if (closed) g.closePath();
        g.setLineDash([]);
        g.lineWidth = 3.5;
        g.strokeStyle = "rgba(0, 0, 0, .5)";
        g.stroke();
        g.setLineDash(dash);
        g.lineWidth = 1.5;
        g.strokeStyle = color;
        g.stroke();
        g.setLineDash([]);
      };
      const knob = (p: Pt, r: number) => {
        g.beginPath();
        g.arc(p[0], p[1], r, 0, Math.PI * 2);
        g.fillStyle = ACCENT;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = INK;
        g.stroke();
      };
      const ring = (u: number, v: number, r: number): Pt[] => Array.from({ length: 64 }, (_, i) => {
        const t = (i / 64) * Math.PI * 2;
        return f.toScreen(u + (Math.cos(t) * r) / f.aspect, v + Math.sin(t) * r);
      });

      line(corners, true, "#fff", [5, 4]);

      // Small, half-clear dots: the picture stays readable underneath.
      const size = clamp((dist(corners[0], corners[3]) / rows) * 0.3, 1.2, 4);
      const placed = dots.map(([u, v, weight]) => ({ p: f.toScreen(u, v), s: size * (0.55 + 0.45 * weight), weight }));
      for (const [color, grow] of [[INK, 1], [ACCENT, 0]] as const) {
        g.fillStyle = color;
        for (const { p, s, weight } of placed) {
          g.globalAlpha = 0.2 + 0.65 * weight;
          g.fillRect(p[0] - s / 2 - grow, p[1] - s / 2 - grow, s + grow * 2, s + grow * 2);
        }
      }
      g.globalAlpha = 1;

      if (a.shape === "side") {
        const ends = sideLine(a, f.aspect);
        if (ends) line([f.toScreen(...ends[0]), f.toScreen(...ends[1])], false, ACCENT);
        const at = sideKnob(a.angle, f.aspect);
        line([f.toScreen(0.5, 0.5), f.toScreen(...at)], false, ACCENT, [3, 5]);
        knob(f.toScreen(...at), 9);
      } else if (a.shape === "circle") {
        line(ring(a.x, a.y, a.radius), true, ACCENT);
        knob(f.toScreen(a.x, a.y), 6);
        knob(f.toScreen(a.x + a.radius / f.aspect, a.y), 8);
      } else if (a.shape === "paint" && cursor.current) {
        line(ring(cursor.current[0], cursor.current[1], tool.current.brush), true, tool.current.erase ? "#ff8a94" : "#fff");
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // `frame` only reads refs and stable objects, so the loop is set up once per editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerId, target]);

  /* ───────────────────────────── pointer ───────────────────────────── */

  const applyDrag = (d: Drag, f: Frame, p: Pt, snap: boolean): void => {
    const a = stored();
    if (!a) return;
    if (d.kind === "paint") {
      const [u, v] = d.last;
      const steps = Math.max(1, Math.ceil(Math.hypot((p[0] - u) * f.aspect, p[1] - v) / Math.max(0.004, tool.current.brush * 0.25)));
      for (let i = 1; i <= steps; i++) paintDab(d.grid, u + ((p[0] - u) * i) / steps, v + ((p[1] - v) * i) / steps, tool.current.brush, f.aspect, d.erase);
      d.last = p;
      strokes.current++;
      schedule();
    } else if (d.kind === "move") {
      write({ x: round(clamp(p[0] + d.du, -0.5, 1.5)), y: round(clamp(p[1] + d.dv, -0.5, 1.5)) });
    } else if (d.kind === "resize") {
      write({ radius: round(clamp(Math.hypot((p[0] - a.x) * f.aspect, p[1] - a.y), 0.02, 2)) });
    } else if (d.kind === "coverage") {
      const { soft } = sideEdge(a);
      write({ coverage: round(clamp(1 - (sideCoordinate(a.angle, p[0], p[1], f.aspect) + soft) / (1 + 2 * soft), 0, 1)) });
    } else {
      let angle = Math.atan2(1 - 2 * p[1], (p[0] - 0.5) * 2 * f.aspect);
      if (snap) angle = Math.round(angle / (Math.PI / 12)) * (Math.PI / 12);
      write({ angle: round(wrapAngle(angle)) });
    }
  };

  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drag.current || (e.button !== 0 && e.button !== 2)) return;
    const f = frame(), a = stored();
    const p = f?.toImage(e.clientX, e.clientY);
    if (!f || !a || !p) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    store.breakCoalescing();
    undoStarted.current = false;
    cursor.current = p;
    const box = e.currentTarget.getBoundingClientRect();
    const at: Pt = [e.clientX - box.left, e.clientY - box.top];
    const id = e.pointerId;
    if (a.shape === "paint") {
      const d: Drag = { kind: "paint", id, grid: decodePaint(a.paint).slice(), last: p, erase: tool.current.erase || e.button === 2 };
      drag.current = d;
      paintDab(d.grid, p[0], p[1], tool.current.brush, f.aspect, d.erase);
      strokes.current++;
      schedule();
    } else if (a.shape === "circle") {
      const centre = f.toScreen(a.x, a.y);
      const rim = dist(centre, f.toScreen(a.x + a.radius / f.aspect, a.y)), from = dist(at, centre);
      if (Math.abs(from - rim) < 20 && from > 14) drag.current = { kind: "resize", id };
      else {
        // Grabbing inside keeps the hand where it is; touching outside brings the circle to the finger.
        const inside = from < rim;
        drag.current = { kind: "move", id, du: inside ? a.x - p[0] : 0, dv: inside ? a.y - p[1] : 0 };
        if (!inside) applyDrag(drag.current, f, p, false);
      }
    } else {
      const onKnob = dist(at, f.toScreen(...sideKnob(a.angle, f.aspect))) < 24;
      drag.current = { kind: onKnob ? "rotate" : "coverage", id };
      if (!onKnob) applyDrag(drag.current, f, p, false);
    }
  };

  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const f = frame();
    const p = f?.toImage(e.clientX, e.clientY);
    if (!f || !p) return;
    cursor.current = p;
    const d = drag.current;
    if (d && d.id === e.pointerId) applyDrag(d, f, p, e.shiftKey);
  };

  const up = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.id !== e.pointerId) return;
    flush();
    drag.current = null;
    store.breakCoalescing();
    if (e.pointerType === "touch") cursor.current = null;
  };

  const fill = (value: number) => {
    store.breakCoalescing();
    undoStarted.current = false;
    write({ paint: value ? encodePaint(new Uint8Array(decodePaint("").length).fill(value)) : "" });
  };

  return (
    <>
      <canvas
        ref={canvas} className={`ips-area ${area.shape}`} aria-label="Area editor: drag on the picture"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onPointerLeave={() => { if (!drag.current) cursor.current = null; }} onContextMenu={(e) => e.preventDefault()}
      />
      {barHost && createPortal(<div className="ips-area-bar" role="toolbar" aria-label="Area tools">
        <b>{target === "emitter" ? "Emit from" : "Disperse"}</b>
        {area.shape === "paint" && (
          <>
            <button type="button" className={`s3-btn${erase ? "" : " on"}`} aria-pressed={!erase} onClick={() => setErase(false)}>Brush</button>
            <button type="button" className={`s3-btn${erase ? " on" : ""}`} aria-pressed={erase} onClick={() => setErase(true)}>Erase</button>
            <input type="range" min={0.02} max={0.25} step={0.005} value={brush} aria-label="Brush size" title="Brush size" onChange={(e) => setBrush(Number(e.target.value))} />
            <button type="button" className="s3-btn" onClick={() => fill(255)}>Fill</button>
            <button type="button" className="s3-btn" onClick={() => fill(0)}>Clear</button>
          </>
        )}
        <button type="button" className="s3-btn on" onClick={() => setAreaEdit(null)}>Done</button>
        <small>{HINTS[area.shape]}</small>
      </div>, barHost)}
    </>
  );
}
