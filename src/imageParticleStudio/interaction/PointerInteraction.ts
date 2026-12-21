/**
 * Mouse / touch / pen → world-space pointers for the simulation.
 *
 * Each pointer is unprojected onto the plane through the camera target that faces the camera, so the same code serves the
 * orthographic 2D view and the orbiting 3D view. Up to MAX_POINTERS fingers work at once. Velocities are smoothed and
 * decay, presence fades in and out, and a press can fire a short-lived radial burst.
 */
import type { OrbitCamera } from "../../studio3d/camera";
import type { InteractionConfig, TriggerEvent } from "../core/types";
import { MAX_BURSTS, MAX_POINTERS } from "../rendering/shaderChunks";
import { createPointerSnapshot } from "../rendering/uniformPacking";
import type { PointerSnapshot } from "../rendering/uniformPacking";

interface Tracked {
  id: number;
  pos: [number, number, number];
  vel: [number, number, number];
  presence: number;
  target: number;
  down: boolean;
  touch: boolean;
  lastTime: number;
}

export class PointerInteraction {
  readonly snapshot: PointerSnapshot = createPointerSnapshot();
  /** When false (camera tool active) pointers are ignored. */
  active = true;
  onTrigger: ((event: TriggerEvent) => void) | null = null;
  private pointers = new Map<number, Tracked>();
  private burstSlot = 0;

  /** World position of a client coordinate on the interaction plane. */
  static unproject(cam: OrbitCamera, rect: DOMRect, clientX: number, clientY: number): [number, number, number] {
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -(((clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const { o, d } = cam.ray(nx, ny);
    const f = cam.forward();
    const denom = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
    if (Math.abs(denom) < 1e-6) return [cam.target[0], cam.target[1], cam.target[2]];
    const t = ((cam.target[0] - o[0]) * f[0] + (cam.target[1] - o[1]) * f[1] + (cam.target[2] - o[2]) * f[2]) / denom;
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  }

  /** Binds DOM listeners; returns a function that removes them. */
  attach(el: HTMLElement, camera: () => OrbitCamera, config: () => InteractionConfig): () => void {
    const place = (e: PointerEvent): [number, number, number] => PointerInteraction.unproject(camera(), el.getBoundingClientRect(), e.clientX, e.clientY);
    const touch = (e: PointerEvent) => e.pointerType === "touch";

    const move = (e: PointerEvent) => {
      if (!this.active) return;
      const now = performance.now();
      let p = this.pointers.get(e.pointerId);
      const pos = place(e);
      if (!p) {
        if (touch(e) && e.buttons === 0) return;
        p = { id: e.pointerId, pos, vel: [0, 0, 0], presence: 0, target: 1, down: e.buttons > 0, touch: touch(e), lastTime: now };
        this.pointers.set(e.pointerId, p);
        this.prune();
      }
      const dt = Math.max(0.004, (now - p.lastTime) / 1000);
      for (let i = 0; i < 3; i++) p.vel[i] += ((pos[i] - p.pos[i]) / dt - p.vel[i]) * 0.4;
      p.pos = pos; p.lastTime = now; p.target = 1; p.down = e.buttons > 0;
    };
    const down = (e: PointerEvent) => {
      if (!this.active) return;
      const pos = place(e);
      const now = performance.now();
      const p: Tracked = this.pointers.get(e.pointerId) ?? { id: e.pointerId, pos, vel: [0, 0, 0], presence: 0, target: 1, down: true, touch: touch(e), lastTime: now };
      p.pos = pos; p.down = true; p.target = 1; p.touch = touch(e); p.lastTime = now;
      this.pointers.set(e.pointerId, p);
      this.prune();
      if (config().burst) this.burst(pos);
      this.onTrigger?.("pointerdown");
    };
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.down = false;
      if (p.touch) p.target = 0;
      this.onTrigger?.("pointerup");
    };
    const leave = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      if (p) { p.target = 0; p.down = false; }
      this.onTrigger?.("pointerleave");
    };
    const enter = () => this.onTrigger?.("pointerenter");

    el.addEventListener("pointermove", move);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", leave);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("pointerenter", enter);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", leave);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("pointerenter", enter);
    };
  }

  private prune(): void {
    while (this.pointers.size > MAX_POINTERS) {
      let oldest: Tracked | undefined;
      for (const p of this.pointers.values()) if (!oldest || p.lastTime < oldest.lastTime) oldest = p;
      if (oldest) this.pointers.delete(oldest.id); else break;
    }
  }

  /** Fires a one-shot radial impulse at a world position. */
  burst(pos: readonly number[]): void {
    const o = this.burstSlot * 4;
    this.snapshot.bursts[o] = pos[0]; this.snapshot.bursts[o + 1] = pos[1]; this.snapshot.bursts[o + 2] = pos[2]; this.snapshot.bursts[o + 3] = 0;
    this.burstSlot = (this.burstSlot + 1) % MAX_BURSTS;
  }

  /** Programmatic pointer (autoplay demos, tests, presets with a scripted cursor). */
  setVirtual(id: number, pos: readonly number[] | null, pressed = false): void {
    if (!pos) { const p = this.pointers.get(id); if (p) p.target = 0; return; }
    let p = this.pointers.get(id);
    const now = performance.now();
    if (!p) { p = { id, pos: [pos[0], pos[1], pos[2]], vel: [0, 0, 0], presence: 0, target: 1, down: pressed, touch: false, lastTime: now }; this.pointers.set(id, p); }
    const dt = Math.max(0.004, (now - p.lastTime) / 1000);
    for (let i = 0; i < 3; i++) p.vel[i] += ((pos[i] - p.pos[i]) / dt - p.vel[i]) * 0.4;
    p.pos = [pos[0], pos[1], pos[2]]; p.target = 1; p.down = pressed; p.lastTime = now;
  }

  /** Advances fades, decays velocities and writes the shader-facing snapshot. */
  update(dt: number): PointerSnapshot {
    const s = this.snapshot;
    let n = 0;
    const decay = Math.exp(-dt * 7);
    for (const p of [...this.pointers.values()]) {
      p.presence += (p.target - p.presence) * Math.min(1, dt * 14);
      for (let i = 0; i < 3; i++) p.vel[i] *= decay;
      if (p.target === 0 && p.presence < 0.01) { this.pointers.delete(p.id); continue; }
      if (n >= MAX_POINTERS) continue;
      const o = n * 4;
      s.pos[o] = p.pos[0]; s.pos[o + 1] = p.pos[1]; s.pos[o + 2] = p.pos[2]; s.pos[o + 3] = p.presence;
      s.vel[o] = p.vel[0]; s.vel[o + 1] = p.vel[1]; s.vel[o + 2] = p.vel[2]; s.vel[o + 3] = p.down ? 1 : 0;
      n++;
    }
    s.count = n;
    for (let b = 0; b < MAX_BURSTS; b++) {
      const o = b * 4 + 3;
      if (s.bursts[o] >= 0) { s.bursts[o] += dt; if (s.bursts[o] > 2.5) s.bursts[o] = -1; }
    }
    return s;
  }

  clear(): void { this.pointers.clear(); this.snapshot.count = 0; for (let b = 0; b < MAX_BURSTS; b++) this.snapshot.bursts[b * 4 + 3] = -1; }
}
