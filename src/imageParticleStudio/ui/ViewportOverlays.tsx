import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { PointerInteraction } from "../interaction/PointerInteraction";
import { FileButton } from "./controls";
import { useStudio } from "./context";

/** Draggable handles for force fields, projected through the live camera. */
export function Gizmos() {
  const { project, runtime, store, prefs } = useStudio();
  const svg = useRef<SVGSVGElement>(null);
  const forces = project.forces;

  useEffect(() => {
    let raf = 0;
    const out: [number, number, number] = [0, 0, 0];
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const rt = runtime(), el = svg.current;
      if (!rt || !el) return;
      const w = el.clientWidth, h = el.clientHeight;
      if (w < 2 || h < 2) return;
      const cam = rt.rig.cam;
      const k = cam.pixelScale(h);
      forces.forEach((f, i) => {
        const g = el.querySelector<SVGGElement>(`[data-force="${i}"]`);
        if (!g) return;
        cam.project(f.position[0], f.position[1], f.position[2], out);
        const visible = out[2] > 0.01 && Math.abs(out[0]) < 1.6 && Math.abs(out[1]) < 1.6;
        g.style.display = visible ? "" : "none";
        if (!visible) return;
        const px = (out[0] * 0.5 + 0.5) * w, py = (0.5 - out[1] * 0.5) * h;
        const scale = cam.ortho ? k : k / Math.max(0.05, out[2]);
        g.setAttribute("transform", `translate(${px.toFixed(1)} ${py.toFixed(1)})`);
        const ring = g.querySelector("circle.ring");
        if (ring) ring.setAttribute("r", String(Math.max(6, Math.min(w, f.radius * scale)).toFixed(1)));
      });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [forces, runtime]);

  if (!prefs.showGizmos || forces.length === 0) return null;

  const drag = (e: ReactPointerEvent<SVGGElement>, index: number) => {
    const rt = runtime();
    if (!rt) return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const root = svg.current;
    if (!root) return;
    const move = (ev: PointerEvent) => {
      const p = PointerInteraction.unproject(rt.rig.cam, root.getBoundingClientRect(), ev.clientX, ev.clientY);
      const cur = store.project.forces[index];
      if (!cur) return;
      const z = store.project.mode === "2d" ? cur.position[2] : p[2];
      store.setValue(`forces.${index}.position`, [Number(p[0].toFixed(3)), Number(p[1].toFixed(3)), Number(z.toFixed(3))], `gizmo:${cur.id}`);
    };
    const up = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); store.breakCoalescing(); };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  return (
    <svg ref={svg} className="ips-gizmos" aria-label="Force field handles">
      {forces.map((f, i) => (
        <g key={f.id} data-force={i} className={f.enabled ? "" : "off"} onPointerDown={(e) => drag(e, i)} style={{ display: "none" }}>
          <circle className="ring" r={40} />
          <circle className="dot" r={6} />
          <text y={-12} x={10}>{f.type}</text>
        </g>
      ))}
    </svg>
  );
}

/** Bracketed numeric read-outs in the corners, in the style of the reference artworks. */
export function Hud() {
  const { project, runtime, prefs } = useStudio();
  const [stats, setStats] = useState({ particles: 0, total: 0, fps: 0, fraction: 1, w: 0, h: 0 });
  useEffect(() => {
    const id = setInterval(() => {
      const rt = runtime();
      if (!rt) return;
      const c = rt.canvas;
      setStats({ particles: rt.stats.particles, total: rt.stats.totalParticles, fps: rt.stats.fps, fraction: rt.stats.fraction, w: c.width, h: c.height });
    }, 400);
    return () => clearInterval(id);
  }, [runtime]);
  if (!prefs.showHud || project.layers.length === 0) return null;
  const n = (v: number) => Math.round(v).toLocaleString("en-US");
  return (
    <div className="ips-hud" aria-hidden="true">
      <span className="tl">[ {project.mode === "3d" ? "3D" : "2D"} · {project.name.slice(0, 28)} ]</span>
      <span className="bl">[ {n(stats.particles)} ]{stats.fraction < 0.995 && <> [ LOD {Math.round(stats.fraction * 100)}% of {n(stats.total)} ]</>}</span>
      <span className="br">[ {n(stats.fps)} fps · {stats.w}×{stats.h} ]</span>
    </div>
  );
}

export function EmptyState({ onSample }: { onSample: () => void }) {
  const { project, importFiles, busy } = useStudio();
  if (project.layers.length > 0) return null;
  return (
    <div className="ips-empty">
      <h2>Turn any image into particles</h2>
      <p>Drop an image here, paste one (Ctrl/⌘ + V), or choose a file. Hundreds of thousands of particles rebuild the picture, break up along its edges, and react to your pointer.</p>
      <div className="ips-row">
        <FileButton label="Choose image…" className="s3-btn on" multiple onFiles={(f) => void importFiles(f, "layer")} />
        <button type="button" className="s3-btn" onClick={onSample}>Use the sample flower</button>
      </div>
      <small>{busy || "PNG with a transparent background gives the cleanest edge dispersion. JPG and WebP work too."}</small>
    </div>
  );
}
