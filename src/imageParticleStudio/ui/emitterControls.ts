import type { Emitter } from "../core/types";

/**
 * Which emitter controls matter for the current emitter state. The Emission tab shows exactly these, so no control is ever
 * dead: a browser test renders every one of them (changed and unchanged) and checks that each shown control changes the
 * picture and each hidden one does not.
 *
 * Ids are the Emitter property names; the wind vector is "wind.0" / "wind.1" / "wind.2".
 */
export function emitterControls(e: Emitter, is3d: boolean): Set<string> {
  const k = new Set<string>([
    "style", "life", "lifeVariation", "prewarm", "intensity",
    "count", "source", "direction", "spread", "reverse",
    "reach", "speedVariation", "drag", "wind.0", "wind.1", "gravity", "turbulence", "swirl", "jitter",
    "size", "sizeStart", "sizeEnd", "sizeVariation", "opacity", "fadeIn", "fadeOut", "streak", "twinkle", "tintAmount", "blend",
  ]);
  if (e.style !== "stream") k.add("period");
  if (e.style === "sweep" || e.style === "ripple" || e.style === "peel") k.add("wave");
  if (!e.prewarm) { k.add("delay"); k.add("ramp"); }
  if (e.direction === "angle") k.add("facing");
  // The sweep front travels along the angle even when the particles themselves fly radially or along the outline.
  if (e.direction === "angle" || e.style === "sweep" || e.style === "peel") k.add("angle");
  if (is3d && e.direction === "angle") k.add("elevation");
  if (is3d) k.add("wind.2");
  if (e.turbulence > 0.001) k.add("turbulenceScale");
  if (e.tintAmount > 0.001) k.add("tint");
  return k;
}

/** Reads a control id (see emitterControls) from an emitter. */
export function emitterValue(e: Emitter, id: string): unknown {
  if (id.startsWith("wind.")) return e.wind[Number(id.slice(5))];
  return (e as unknown as Record<string, unknown>)[id];
}
