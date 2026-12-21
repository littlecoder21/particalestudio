/**
 * Timeline evaluation and playback control. Pure and deterministic: the same project and the same time always give
 * the same values, which is what makes video export and the standalone player match the editor.
 */
import { ease } from "./easing";
import type { AnimLayer, Keyframe, LoopMode, TimelineConfig, Track, Trigger, TriggerEvent } from "../core/types";

/** Value of a keyframe track at time t (seconds). Undefined when the track has no keys. */
export function evaluateKeys(keys: Keyframe[], t: number): number | undefined {
  const n = keys.length;
  if (n === 0) return undefined;
  if (t <= keys[0].t) return keys[0].v;
  if (t >= keys[n - 1].t) return keys[n - 1].v;
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keys[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = keys[lo], b = keys[hi];
  const span = b.t - a.t;
  const u = span > 1e-9 ? (t - a.t) / span : 1;
  return a.v + (b.v - a.v) * ease(a.ease, u);
}

export const evaluateTrack = (track: Track, t: number): number | undefined => evaluateKeys(track.keys, t);

export interface LayerClock {
  /** Time inside the layer's own 0..duration range. */
  local: number;
  /** False until the layer's delay has passed. */
  started: boolean;
  /** True once a non-looping (or finite) layer has played through; it then holds its last values. */
  finished: boolean;
}

/** Maps global time to a layer's local time, honouring delay, speed, reverse, loop, ping-pong and repeat count. */
export function layerClock(layer: Pick<AnimLayer, "delay" | "speed" | "reverse" | "loop" | "repeat" | "duration">, time: number): LayerClock {
  const reverse = layer.reverse !== layer.speed < 0;
  const speed = Math.abs(layer.speed) || 1e-6;
  const t = (time - layer.delay) * speed;
  const d = Math.max(1e-6, layer.duration);
  if (t < 0) return { local: reverse ? d : 0, started: false, finished: false };
  let local: number;
  let finished = false;
  if (layer.loop === "none") {
    finished = t >= d;
    local = Math.min(t, d);
  } else {
    const cycles = layer.repeat > 0 ? layer.repeat + 1 : Infinity;
    if (t >= cycles * d) {
      finished = true;
      local = layer.loop === "pingpong" && cycles % 2 === 0 ? 0 : d;
    } else if (layer.loop === "loop") {
      local = t % d;
    } else {
      const phase = t % (2 * d);
      local = phase <= d ? phase : 2 * d - phase;
    }
  }
  return { local: reverse ? d - local : local, started: true, finished };
}

/** Folds the playhead into the timeline's 0..duration range for the chosen loop mode. */
export function wrapTime(time: number, duration: number, loop: LoopMode): number {
  const d = Math.max(1e-6, duration);
  if (loop === "none") return Math.min(Math.max(time, 0), d);
  if (loop === "loop") return ((time % d) + d) % d;
  const phase = ((time % (2 * d)) + 2 * d) % (2 * d);
  return phase <= d ? phase : 2 * d - phase;
}

/** The latest keyframe time across a timeline, so the editor can size the ruler. */
export function contentEnd(timeline: TimelineConfig): number {
  let end = 0;
  for (const l of timeline.layers) for (const tr of l.tracks) for (const k of tr.keys) end = Math.max(end, l.delay + k.t / Math.max(0.05, Math.abs(l.speed)));
  return end;
}

/** Playhead state shared by the editor, the standalone player and the video exporter. */
export class PlaybackController {
  /** Unwrapped time in seconds since the last restart. */
  time = 0;
  playing = false;
  reversed = false;
  /** Layers restarted or stopped by triggers: id → time offset at which they (re)started. */
  readonly layerStart = new Map<string, number>();
  readonly layerStopped = new Set<string>();

  constructor(private timeline: TimelineConfig) {
    this.playing = timeline.autoplay;
  }

  setTimeline(timeline: TimelineConfig): void {
    this.timeline = timeline;
  }

  get duration(): number { return this.timeline.duration; }

  advance(dt: number): void {
    if (!this.playing) return;
    const step = dt * this.timeline.speed * (this.reversed ? -1 : 1);
    this.time += step;
    if (this.timeline.loop === "none") {
      if (this.time >= this.timeline.duration) { this.time = this.timeline.duration; this.playing = false; }
      else if (this.time <= 0) { this.time = 0; this.playing = false; }
    } else if (this.timeline.loop === "loop") {
      const d = this.timeline.duration;
      if (this.time > d || this.time < 0) {
        this.time = ((this.time % d) + d) % d;
        // Looping restarts every animation layer so one-shot clips replay on each pass.
        this.layerStart.clear();
      }
    }
  }

  /** Playhead position inside the timeline range. */
  get position(): number { return wrapTime(this.time, this.timeline.duration, this.timeline.loop); }

  seek(t: number): void { this.time = Math.max(0, t); this.layerStart.clear(); this.layerStopped.clear(); }
  play(): void { if (this.timeline.loop === "none" && this.time >= this.timeline.duration) this.time = 0; this.playing = true; }
  pause(): void { this.playing = false; }
  stop(): void { this.playing = false; this.time = 0; this.layerStart.clear(); this.layerStopped.clear(); }

  /** Time to hand an animation layer, after trigger restarts. */
  timeFor(layerId: string): number {
    return this.time - (this.layerStart.get(layerId) ?? 0);
  }

  isStopped(layerId: string): boolean { return this.layerStopped.has(layerId); }

  /** Runs every trigger bound to `event`. */
  fire(event: TriggerEvent): void {
    for (const trigger of this.timeline.triggers) if (trigger.event === event) this.apply(trigger);
  }

  private apply(t: Trigger): void {
    switch (t.action) {
      case "play": this.play(); break;
      case "pause": this.pause(); break;
      case "toggle": if (this.playing) this.pause(); else this.play(); break;
      case "restart": this.seek(0); this.playing = true; break;
      case "reverse": this.reversed = !this.reversed; this.playing = true; break;
      case "playLayer": this.layerStopped.delete(t.layerId); this.layerStart.set(t.layerId, this.time); this.playing = true; break;
      case "stopLayer": this.layerStopped.add(t.layerId); break;
    }
  }
}
