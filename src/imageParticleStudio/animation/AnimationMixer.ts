/**
 * AnimationMixer: evaluates every animation layer at a point in time and blends the results into one overlay of
 * parameter values. The project itself is never modified; renderers ask the overlay first and fall back to the
 * project's static value, so animation is non-destructive and previews need no export.
 */
import { readParam } from "../core/params";
import type { ImageProject } from "../core/types";
import { ease } from "./easing";
import type { EasingName } from "./easing";
import { evaluateTrack, layerClock } from "./Timeline";
import type { PlaybackController } from "./Timeline";

interface Tween { path: string; from: number; to: number; start: number; duration: number; easing: EasingName }

export class Overlay {
  readonly values = new Map<string, number>();

  get size(): number { return this.values.size; }

  clear(): void { this.values.clear(); }

  /** The animated value for `key`, or `base` when nothing animates it. */
  get(key: string, base: number): number {
    if (this.values.size === 0) return base;
    const v = this.values.get(key);
    return v === undefined ? base : v;
  }
}

export class AnimationMixer {
  readonly overlay = new Overlay();
  private tweens = new Map<string, Tween>();
  /** Finished tweens keep their value until the owner commits it to the project and calls release(). */
  private held = new Map<string, number>();
  private clock = 0;
  /** Called when a runtime tween (Assemble / Disassemble buttons) finishes, so the UI can commit the value. */
  onTweenDone: ((path: string, value: number) => void) | null = null;

  /** Smoothly drives one parameter from its current value to `to`, independent of the timeline. */
  tween(path: string, from: number, to: number, duration: number, easing: EasingName = "inOutCubic"): void {
    this.held.delete(path);
    this.tweens.set(path, { path, from, to, start: this.clock, duration: Math.max(0.001, duration), easing });
  }

  cancelTween(path: string): void { this.tweens.delete(path); this.held.delete(path); }
  /** Drop a held value once the project itself carries it. */
  release(path: string): void { this.held.delete(path); }
  get busy(): boolean { return this.tweens.size > 0; }

  /** Rebuilds the overlay for the current playhead. `dt` advances runtime tweens. */
  evaluate(project: ImageProject, playback: PlaybackController, dt: number): Overlay {
    this.clock += dt;
    const out = this.overlay.values;
    out.clear();
    for (const layer of project.timeline.layers) {
      if (!layer.enabled || layer.weight <= 0 || playback.isStopped(layer.id)) continue;
      const clock = layerClock(layer, playback.timeFor(layer.id));
      if (!clock.started) continue;
      for (const track of layer.tracks) {
        if (!track.enabled || track.keys.length === 0) continue;
        const value = evaluateTrack(track, clock.local);
        if (value === undefined) continue;
        const current = out.get(track.path) ?? readParam(project, track.path);
        if (current === undefined) continue;
        if (layer.blend === "additive") {
          const origin = track.keys[0].v;
          out.set(track.path, current + (value - origin) * layer.weight);
        } else {
          out.set(track.path, current + (value - current) * layer.weight);
        }
      }
    }
    for (const [path, value] of this.held) out.set(path, value);
    for (const tw of this.tweens.values()) {
      const u = (this.clock - tw.start) / tw.duration;
      const done = u >= 1;
      const value = tw.from + (tw.to - tw.from) * ease(tw.easing, u);
      out.set(tw.path, done ? tw.to : value);
      if (done) {
        this.tweens.delete(tw.path);
        this.held.set(tw.path, tw.to);
        this.onTweenDone?.(tw.path, tw.to);
      }
    }
    return this.overlay;
  }
}
