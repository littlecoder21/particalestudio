/** Turns a Shader Studio project into a flat "skin": a shader that paints a square texture for the 3D materials. */
import { buildFragmentSource, motionOf, staticUniforms } from "../builder";
import type { ShaderProject } from "../types";
import type { RuntimeSkin } from "./runtime/types";
import { shakeGlsl } from "./shake";

/** Image masks and pointer effects belong to the flat canvas, so a skin renders the procedural art only. */
export function skinProject(p: ShaderProject): ShaderProject {
  return {
    ...p,
    geometryMode: false,
    mask: { ...p.mask, enabled: false },
    interaction: "Off",
    touch: { ...p.touch, source: "mode" },
    ripples: false,
    idleDrift: false,
    vignette: 0,
    grain: 0,
    layers: p.layers.filter((layer) => layer.region !== "Outside"),
  };
}

const round = (v: number): number => Math.round(v * 10000) / 10000;
const cache = new Map<string, RuntimeSkin>();

export function buildSkin(project: ShaderProject): RuntimeSkin {
  const q = skinProject(project);
  const key = JSON.stringify(q);
  let skin = cache.get(key);
  if (skin) return skin;

  const fs = shakeGlsl(buildFragmentSource(q));
  const u: RuntimeSkin["u"] = {};
  for (const [name, value] of staticUniforms(q)) {
    /* skip uniforms the shrunken shader no longer declares */
    if (!new RegExp(`\\b${name.replace("[0]", "")}\\b`).test(fs)) continue;
    u[name] = Array.isArray(value) ? value.map(round) : round(value);
  }
  const motion = motionOf(q);
  skin = {
    fs,
    u,
    speed: motion.playing ? round(motion.speed) : 0,
    spin: motion.playing ? round(motion.spin) : 0,
    rot: round(motion.rotation),
    shift: round(motion.paletteShift),
    cycle: motion.playing ? round(motion.paletteSpeed) : 0,
  };
  if (cache.size > 60) cache.delete(cache.keys().next().value as string);
  cache.set(key, skin);
  return skin;
}
