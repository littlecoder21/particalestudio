/**
 * The live camera. The project stores the saved camera; the rig holds the camera the user is currently moving and tells the
 * owner when a gesture ends so it can be committed back to the project. Animated camera tracks override it every frame.
 */
import { OrbitCamera } from "../../studio3d/camera";
import type { CameraConfig, StudioMode } from "../core/types";

export type CameraTool = "interact" | "camera";

export class CameraRig {
  readonly cam = new OrbitCamera();
  mode: StudioMode = "2d";
  onCommit: ((camera: CameraConfig) => void) | null = null;
  private appliedKey = "";
  private committedKey = "";
  private dragging: null | { x: number; y: number; button: number; pan: boolean } = null;
  private pinch = 0;
  private touches = new Map<number, { x: number; y: number }>();

  private static key(c: CameraConfig): string { return JSON.stringify(c); }

  /** Follows the project's camera when it changes from outside (inspector, presets, undo) or while a timeline animates it. */
  sync(config: CameraConfig, mode: StudioMode, animated: boolean): void {
    this.mode = mode;
    const key = CameraRig.key(config);
    if (animated || (key !== this.appliedKey && key !== this.committedKey)) {
      this.cam.apply(config);
      this.appliedKey = key;
      if (animated) this.committedKey = "";
    }
    if (mode === "2d") { this.cam.yaw = 0; this.cam.pitch = 0; this.cam.ortho = true; this.cam.autoRotate = 0; }
  }

  config(base: CameraConfig): CameraConfig {
    const s = this.cam.toSettings();
    return { ...base, projection: s.projection, fov: s.fov, distance: s.distance, yaw: s.yaw, pitch: s.pitch, target: [...s.target] as CameraConfig["target"] };
  }

  private commit(base: CameraConfig): void {
    const next = this.config(base);
    this.committedKey = CameraRig.key(next);
    this.appliedKey = this.committedKey;
    this.onCommit?.(next);
  }

  reset(config: CameraConfig): void { this.cam.apply(config); this.appliedKey = CameraRig.key(config); }

  /** Binds orbit / pan / zoom gestures. `tool()` decides whether a plain drag moves the camera or the particles. */
  attach(el: HTMLElement, tool: () => CameraTool, base: () => CameraConfig): () => void {
    const camera = this.cam;
    const orbitAllowed = () => this.mode === "3d";

    const down = (e: PointerEvent) => {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) { this.pinch = this.pinchDistance(); this.dragging = null; return; }
      const wantsCamera = tool() === "camera" || e.button === 1 || e.button === 2 || e.shiftKey || e.altKey;
      if (!wantsCamera) return;
      const pan = e.button === 1 || e.button === 2 || e.shiftKey || !orbitAllowed();
      this.dragging = { x: e.clientX, y: e.clientY, button: e.button, pan };
      camera.dragging = true;
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) {
        const d = this.pinchDistance();
        if (this.pinch > 0 && d > 0) camera.dolly(this.pinch / d);
        this.pinch = d;
        return;
      }
      const g = this.dragging;
      if (!g) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      g.x = e.clientX; g.y = e.clientY;
      const rect = el.getBoundingClientRect();
      if (g.pan) camera.pan(dx / rect.height, dy / rect.height);
      else { camera.orbit(-dx * 0.006, dy * 0.006); camera.yawVel = -dx * 0.006 * 60 * 0.3; camera.pitchVel = dy * 0.006 * 60 * 0.3; }
    };
    const up = (e: PointerEvent) => {
      this.touches.delete(e.pointerId);
      if (this.touches.size < 2) this.pinch = 0;
      if (this.dragging) { this.dragging = null; camera.dragging = false; this.commit(base()); }
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.dolly(Math.exp(e.deltaY * 0.0012));
      this.commit(base());
    };
    const context = (e: Event) => e.preventDefault();
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("contextmenu", context);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("contextmenu", context);
    };
  }

  private pinchDistance(): number {
    const pts = [...this.touches.values()];
    return pts.length < 2 ? 0 : Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  }
}
