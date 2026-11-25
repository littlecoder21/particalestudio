/**
 * Packs an Appearance3D object into the `uAp` vec4 array read by the particle vertex shader.
 *
 * One flat Float32Array is shared by all three renderers (studio WebGL2, Three.js export engine and the classic
 * export runtime), so a look can never drift between preview and export. Slot map (vec4 index: contents):
 *
 *  0 on, seed, glow-radius cap, distribution       1 core size, size var, brightness, opacity
 *  2 sharpness, brightness var, opacity var, micro  3 profile, cumulative mix core / glow / atmospheric
 *  4 glow on, intensity, radius, softness           5 outer halo, falloff, glow share, glow threshold
 *  6 radius var, speed, glow rgb.rg                 7 glow rgb.b, glow colour on, depth amount, near/far balance
 *  8 perspective, depth opacity, depth brightness, drift
 *  9 glints, flicker, pulse, rim                   10 hollow, sheen, sheen angle, sheen speed
 * 11 sheen width, colour mode, colour intensity, hue 12 tint rgb, depth tint
 * 13 speed response, form, form share, form length  14 form width, taper, aspect, spin
 * 15 align, form glow, form size, curl             16 structure on, shape aware, edge glow, edge width
 * 17 edge rgb, edge colour amount                  18 serration, serration scale, edge size, interior dim
 * 19 pattern, scale, strength, angle               20 warp, flow contour, outward, curl
 * 21 flow swirl, radial, directional, angle        22 flow scale, speed, turbulence, -
 * 23 ramp mode, blend, shift, scale                24 ramp speed, variation, angle, span
 * 25 ramp stops, wave mode, strength, speed        26 wave width, cycles, reveal mode, reveal time
 * 27 reveal hold, soft, anim angle, -              28-33 ramp stops (rgb, 1)
 */
import {
  COLOR_RESPONSES, CORE_PROFILES, DISTRIBUTIONS, FORM_ALIGNS, GLOW_FALLOFFS, INTERIOR_PATTERNS, PARTICLE_FORMS,
  RAMP_MODES, REVEAL_MODES, WAVE_MODES, type Appearance3D, type ParticleStyle,
} from "./types";

/** Number of vec4 slots in `uAp`. The shader declares `uniform vec4 uAp[AP_SLOTS]`. */
export const AP_SLOTS = 34;
export const APPEARANCE_UNIFORM_NAMES = ["uAp"] as const;

/** Profile used when "Auto" is selected (1 hard point, 2 soft point, 3 tiny disc, 4 light point, 5 micro dot). */
const AUTO_PROFILE: Record<ParticleStyle, number> = {
  "Fine Dust": 1, Luminous: 4, Atmospheric: 2, Spark: 5, Starfield: 3, Energy: 4, Soft: 2,
};
const HALO_CAP = { High: 8, Balanced: 5, Performance: 3 } as const;
const OUTER_HALO = { High: 1, Balanced: 0.55, Performance: 0 } as const;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

function rgb(value: string, out: number[]): void {
  const m = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  if (!m) { out[0] = out[1] = out[2] = 1; return; }
  out[0] = parseInt(m[1], 16) / 255; out[1] = parseInt(m[2], 16) / 255; out[2] = parseInt(m[3], 16) / 255;
}

/** Writes the whole uniform block. A missing or disabled appearance writes zeros (slot 0 `on` = 0 selects the classic shader path). */
export function packAppearance(ap: Appearance3D | undefined, out: Float32Array): Float32Array {
  out.fill(0);
  if (!ap || !ap.enabled) return out;
  const s = ap.structure, st = s.enabled;
  const c = [1, 1, 1];
  const set = (slot: number, x = 0, y = 0, z = 0, w = 0) => { const o = slot * 4; out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = w; };

  const mixTotal = ap.mix.core + ap.mix.glow + ap.mix.atmospheric + ap.mix.spark;
  const m = mixTotal > 0 ? [ap.mix.core / mixTotal, ap.mix.glow / mixTotal, ap.mix.atmospheric / mixTotal] : [1, 0, 0];
  const profile = ap.core.profile === "Auto" ? AUTO_PROFILE[ap.style] : CORE_PROFILES.indexOf(ap.core.profile);

  set(0, 1, ap.seed, HALO_CAP[ap.quality], DISTRIBUTIONS.indexOf(ap.distribution));
  set(1, ap.core.size, ap.core.sizeVariation, ap.core.brightness, ap.core.opacity);
  set(2, ap.core.sharpness, ap.core.brightnessVariation, ap.core.opacityVariation, ap.core.microScale);
  set(3, profile, m[0], m[0] + m[1], m[0] + m[1] + m[2]);

  rgb(ap.glow.color || "#ffffff", c);
  set(4, ap.glow.enabled ? 1 : 0, ap.glow.intensity, ap.glow.radius, ap.glow.softness);
  set(5, ap.glow.halo * OUTER_HALO[ap.quality], GLOW_FALLOFFS.indexOf(ap.glow.falloff), ap.glow.probability, ap.glow.threshold);
  set(6, ap.glow.variation, ap.glow.velocity, c[0], c[1]);
  set(7, c[2], ap.glow.color ? 1 : 0, ap.depth.enabled ? ap.depth.amount : 0, ap.depth.layers);
  set(8, ap.depth.perspective, ap.depth.opacity, ap.depth.brightness, ap.depth.enabled ? ap.depth.drift : 0);

  set(9, ap.accents.glints, ap.accents.flicker, ap.accents.pulse, ap.light.rim);
  set(10, ap.light.hollow, ap.light.sheen, rad(ap.light.sheenAngle), ap.light.sheenSpeed);
  rgb(ap.color.tint, c);
  set(11, ap.light.sheenWidth, COLOR_RESPONSES.indexOf(ap.color.mode), ap.color.intensity, ap.color.hue);
  set(12, c[0], c[1], c[2], ap.color.depthTint);

  const form = PARTICLE_FORMS.indexOf(ap.form.kind);
  set(13, ap.color.velocity, form, form === 0 ? 0 : ap.form.share, ap.form.length);
  set(14, ap.form.width, ap.form.taper, ap.form.aspect, ap.form.spin);
  set(15, FORM_ALIGNS.indexOf(ap.form.align), ap.form.glow, ap.form.size, ap.form.curl);

  if (!st) return out;
  set(16, 1, s.shapeAware ? 1 : 0, s.edge.glow, s.edge.width);
  rgb(s.edge.color || "#ffffff", c);
  set(17, c[0], c[1], c[2], s.edge.color ? s.edge.colorAmount : 0);
  set(18, s.edge.serration, s.edge.serrationScale, s.edge.size, s.interior.dim);
  set(19, INTERIOR_PATTERNS.indexOf(s.interior.pattern), s.interior.scale, s.interior.strength, rad(s.interior.angle));
  set(20, s.interior.warp, s.flow.contour, s.flow.outward, s.flow.curl);
  set(21, s.flow.swirl, s.flow.radial, s.flow.directional, rad(s.flow.angle));
  set(22, s.flow.scale, s.flow.speed, s.flow.turbulence, 0);
  set(23, RAMP_MODES.indexOf(s.ramp.mode), s.ramp.blend, s.ramp.shift, s.ramp.scale);
  set(24, s.ramp.speed, s.ramp.variation, rad(s.ramp.angle), s.ramp.span);
  const count = Math.min(6, s.ramp.stops.length);
  set(25, count, WAVE_MODES.indexOf(s.anim.waveMode), s.anim.waveStrength, s.anim.waveSpeed);
  set(26, s.anim.waveWidth, s.anim.waveCycles, REVEAL_MODES.indexOf(s.anim.revealMode), s.anim.revealTime);
  set(27, s.anim.revealHold, s.anim.revealSoft, rad(s.anim.angle), 0);
  for (let i = 0; i < count; i++) { rgb(s.ramp.stops[i], c); set(28 + i, c[0], c[1], c[2], 1); }
  return out;
}

/**
 * A renderer-owned uniform block. `update` repacks only when the appearance object changes (renderers receive a
 * new object whenever a setting changes), so the per-frame cost is one reference comparison.
 */
export class AppearanceUniforms {
  readonly data = new Float32Array(AP_SLOTS * 4);
  private source: Appearance3D | undefined | null = null;
  update(ap: Appearance3D | undefined): Float32Array {
    if (ap !== this.source) { this.source = ap; packAppearance(ap, this.data); }
    return this.data;
  }
}
