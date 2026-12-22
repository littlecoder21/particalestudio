/**
 * GLSL building blocks shared by the simulation and render shaders.
 * Integer ids used here mirror the order of the TypeScript enums (EASING_NAMES, FORMATION_MODES, DEFORMER_TYPES,
 * FORCE_TYPES, INTERACTION_MODES, SCATTER_SHAPES, STAGGER_BY); tests assert that the orders have not drifted.
 */

export const MAX_DEFORMERS = 8;
export const MAX_FORCES = 8;
export const MAX_POINTERS = 5;
export const MAX_BURSTS = 4;
export const MAX_PALETTE = 8;

export const GLSL_COMMON = /* glsl */ `
const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash13(i), b = hash13(i + vec3(1, 0, 0)), c = hash13(i + vec3(0, 1, 0)), d = hash13(i + vec3(1, 1, 0));
  float e = hash13(i + vec3(0, 0, 1)), g = hash13(i + vec3(1, 0, 1)), h = hash13(i + vec3(0, 1, 1)), k = hash13(i + vec3(1, 1, 1));
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
vec3 vnoise3(vec3 p) {
  return vec3(vnoise(p), vnoise(p + vec3(31.4, 17.2, 5.9)), vnoise(p + vec3(7.7, 63.1, 29.3)));
}
vec3 curlNoise(vec3 p) {
  const float e = 0.12;
  vec3 dx = vec3(e, 0.0, 0.0), dy = vec3(0.0, e, 0.0), dz = vec3(0.0, 0.0, e);
  vec3 px0 = vnoise3(p - dx), px1 = vnoise3(p + dx);
  vec3 py0 = vnoise3(p - dy), py1 = vnoise3(p + dy);
  vec3 pz0 = vnoise3(p - dz), pz1 = vnoise3(p + dz);
  return vec3(py1.z - py0.z - pz1.y + pz0.y, pz1.x - pz0.x - px1.z + px0.z, px1.y - px0.y - py1.x + py0.x) / (2.0 * e);
}
vec3 safeNormalize(vec3 v) { float l = length(v); return l > 1e-6 ? v / l : vec3(0.0); }
vec2 rot2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

float easeBounce(float t) {
  const float n1 = 7.5625, d1 = 2.75;
  if (t < 1.0 / d1) return n1 * t * t;
  if (t < 2.0 / d1) { t -= 1.5 / d1; return n1 * t * t + 0.75; }
  if (t < 2.5 / d1) { t -= 2.25 / d1; return n1 * t * t + 0.9375; }
  t -= 2.625 / d1;
  return n1 * t * t + 0.984375;
}
float ease(int id, float t) {
  t = clamp(t, 0.0, 1.0);
  const float C1 = 1.70158, C2 = 2.5949095, C3 = 2.70158, C4 = 2.0943951;
  if (id == 0) return t;
  if (id == 1) return t * t;
  if (id == 2) return 1.0 - (1.0 - t) * (1.0 - t);
  if (id == 3) return t < 0.5 ? 2.0 * t * t : 1.0 - pow(-2.0 * t + 2.0, 2.0) / 2.0;
  if (id == 4) return t * t * t;
  if (id == 5) return 1.0 - pow(1.0 - t, 3.0);
  if (id == 6) return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
  if (id == 7) return 1.0 - cos(t * PI * 0.5);
  if (id == 8) return sin(t * PI * 0.5);
  if (id == 9) return -(cos(PI * t) - 1.0) / 2.0;
  if (id == 10) return t >= 1.0 ? 1.0 : 1.0 - pow(2.0, -10.0 * t);
  if (id == 11) return t <= 0.0 ? 0.0 : t >= 1.0 ? 1.0 : t < 0.5 ? pow(2.0, 20.0 * t - 10.0) / 2.0 : (2.0 - pow(2.0, -20.0 * t + 10.0)) / 2.0;
  if (id == 12) return 1.0 + C3 * pow(t - 1.0, 3.0) + C1 * pow(t - 1.0, 2.0);
  if (id == 13) return t < 0.5 ? (pow(2.0 * t, 2.0) * ((C2 + 1.0) * 2.0 * t - C2)) / 2.0 : (pow(2.0 * t - 2.0, 2.0) * ((C2 + 1.0) * (t * 2.0 - 2.0) + C2) + 2.0) / 2.0;
  if (id == 14) return t <= 0.0 ? 0.0 : t >= 1.0 ? 1.0 : pow(2.0, -10.0 * t) * sin((t * 10.0 - 0.75) * C4) + 1.0;
  return easeBounce(t);
}
`;

/**
 * Where a particle sits when the image is fully formed ("home"), including the layer transform and the depth controls.
 * Shared by the simulation and the emitter so both agree to the last bit. Needs GLSL_COMMON (rot2).
 */
export const GLSL_HOME = /* glsl */ `
uniform vec4 uXf, uXf2, uDepthA, uDepthB;

float depthZ(float raw, vec2 xy, float rz) {
  float d = uDepthA.y > 0.5 ? 1.0 - raw : raw;
  float span = max(1e-4, uDepthB.x - uDepthA.w);
  d = clamp((d - uDepthA.w) / span, 0.0, 1.0);
  float r = length(xy);
  float t = clamp((r - 0.4) / 0.8, 0.0, 1.0);
  float att = 1.0 - uDepthB.z * t * t * (3.0 - 2.0 * t);
  return (d - 0.5 + uDepthA.z) * uDepthA.x * att + (rz - 0.5) * uDepthB.y + uDepthB.w * 0.5 * r * r;
}
vec3 homeOf(vec4 pd, vec4 rr) {
  vec2 xy = pd.xy * vec2(uXf2.y, uXf2.z);
  float z = depthZ(pd.z, xy, rr.z);
  return vec3(rot2(xy, uXf2.x), z) * uXf.w + uXf.xyz;
}
`;

/**
 * The layer's colour pipeline (colour mode, hue, brightness, contrast, saturation), shared by the image particles and the
 * emitted ones so a dust cloud follows whatever colour mode the image uses. Needs GLSL_COMMON. `p` is the particle's
 * world position, `t` the shader clock.
 */
export const GLSL_STYLE = /* glsl */ `
uniform vec4 uAppB, uAppC, uAppD, uAppF, uDispC;
uniform vec3 uPal[${MAX_PALETTE}];
uniform int uPalN;
uniform vec3 uMono;

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
vec3 paletteAt(float t) {
  float x = clamp(t, 0.0, 1.0) * float(max(uPalN - 1, 0));
  int i0 = int(floor(x));
  int i1 = min(i0 + 1, max(uPalN - 1, 0));
  return mix(uPal[i0], uPal[i1], fract(x));
}
float pingPong(float t) { return abs(fract(t * 0.5) * 2.0 - 1.0); }

vec3 styleColor(vec3 c, vec3 rr, float group, float depthRaw, vec3 p, float t) {
  float l0 = dot(c, vec3(0.2126, 0.7152, 0.0722));
  int mode = int(uAppC.y + 0.5);
  float anim = t * uAppF.z;
  float ca = uAppF.w;
  float ph = ca * anim * 0.1;
  if (mode != 0) {
    vec3 mc = c;
    if (mode == 1) mc = uMono * (0.25 + 0.75 * l0);
    else if (mode == 2) mc = uPal[int(mod(floor(group + 0.5), float(uPalN)))] * (0.55 + 0.6 * l0);
    else if (mode == 3) mc = paletteAt(pingPong(clamp(0.5 + p.x / max(uDispC.x, 0.2) * 0.3 + p.y * 0.3, 0.0, 1.0) + ph));
    else if (mode == 4) mc = uPal[min(int(floor(rr.y * float(uPalN))), uPalN - 1)] * (0.7 + 0.4 * l0);
    else if (mode == 5) mc = paletteAt(pingPong(l0 + ph));
    else if (mode == 6) mc = paletteAt(pingPong(depthRaw + ph));
    else if (mode == 7) mc = paletteAt(pingPong(clamp(0.5 + p.x / max(uDispC.x, 0.2) * 0.5, 0.0, 1.0) + ph));
    else if (mode == 8) { float L = max(2.0, uAppD.x); mc = floor(c * L + 0.5) / L; }
    c = mix(c, mc, uAppC.w);
  }
  c *= 1.0 + (rr.y - 0.5) * uAppC.z * 0.8;
  vec3 hsv = rgb2hsv(max(c, vec3(0.0)));
  hsv.x = fract(hsv.x + uAppC.x + (rr.z - 0.5) * uAppC.z * 0.08 + (mode == 0 ? ca * fract(anim * 0.1 + l0 * 0.6) : 0.0));
  c = hsv2rgb(hsv);
  float lc = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(lc), c, uAppB.w);
  c = (c - 0.5) * uAppB.z + 0.5;
  c *= uAppB.y;
  return c;
}
`;

/** Scatter + formation target. Mirrors animation/FormationEngine.ts. Needs uFormA..D, uEnv (aspect, depthScatter). */
export const GLSL_FORMATION = /* glsl */ `
vec3 scatterVec(float shape, vec3 r, float rnd) {
  int s = int(shape + 0.5);
  float rad = 1.0 + (r.z - 1.0) * rnd;
  if (s == 1) return r * 2.0 - 1.0;
  if (s == 2) return vec3(r.x * 2.0 - 1.0, r.y * 2.0 - 1.0, 0.0);
  if (s == 3) { float a = r.x * TAU, rr = sqrt(r.y); return vec3(rr * cos(a), rr * sin(a), 0.0); }
  float a = r.x * TAU, z = r.y * 2.0 - 1.0, q = sqrt(max(0.0, 1.0 - z * z));
  if (s == 4) return vec3(q * cos(a), q * sin(a), z);
  return vec3(q * cos(a) * rad, q * sin(a) * rad, z * rad);
}

float staggerKey(int by, vec3 r, vec3 H, float luma, float depth, float group, float edge) {
  if (by == 1) return clamp(H.x / uEnv.x * 0.5 + 0.5, 0.0, 1.0);
  if (by == 2) return clamp(H.y * 0.5 + 0.5, 0.0, 1.0);
  if (by == 3) return clamp(length(H.xy) / (1.2 * max(1.0, uEnv.x)), 0.0, 1.0);
  if (by == 4) return clamp(luma, 0.0, 1.0);
  if (by == 5) return clamp(depth, 0.0, 1.0);
  if (by == 6) { float g = max(1.0, floor(uFormD.w + 0.5)); return mod(floor(group + 0.5), g) / g; }
  if (by == 7) return clamp(edge, 0.0, 1.0);
  return r.x;
}

float localProgress(float progress, vec3 r, vec3 H, float luma, float depth, float group, float edge) {
  float k = staggerKey(int(uFormB.x + 0.5), r, H, luma, depth, group, edge);
  float stag = uFormA.w;
  float lp = clamp(progress * (1.0 + stag) - stag * k, 0.0, 1.0);
  return ease(int(uFormA.z + 0.5), lp);
}

vec3 formationTarget(float e, vec3 H, vec3 r) {
  int mode = int(uFormA.x + 0.5);
  float str = uFormB.y, rnd = uFormB.z, turns = uFormB.w;
  vec3 S = scatterVec(uFormC.w, r, rnd);
  S.z *= uEnv.y;
  vec3 dirN = safeNormalize(vec3(uFormC.xy, uFormC.z * uEnv.y));
  vec3 st = uFormD.xyz;
  float r0 = r.x, r1 = r.y;
  if (mode == 0) return mix(st + S * str, H, e);
  if (mode == 3) return mix(st + S * (0.03 * str * rnd), H, e);
  if (mode == 4) {
    vec3 o = safeNormalize(H - st + S * (rnd * 0.6));
    return mix(H + o * (str * (0.6 + 0.8 * r0)), H, e);
  }
  if (mode == 5) {
    float sc = 1.0 + str * (0.5 + r0 * rnd);
    return st + (H - st) * (sc + (1.0 - sc) * e);
  }
  if (mode == 6) {
    float sc = clamp(1.0 - 0.35 * str, 0.02, 1.0) * (1.0 - 0.3 * rnd * r0);
    return st + (H - st) * (sc + (1.0 - sc) * e);
  }
  if (mode == 7) return mix(H - dirN * (str * (0.5 + rnd * r0)), H, e);
  if (mode == 8) {
    float d = str * (0.4 + 1.2 * r0 * rnd);
    float k = 0.25 * str * rnd;
    return mix(H + dirN * d + S * k, H, e);
  }
  if (mode == 2) {
    vec3 perp = vec3(-dirN.y, dirN.x, 0.0);
    float inv = 1.0 - e;
    float along = str * (0.6 + 0.8 * r0 * rnd) * inv;
    float wig = sin(e * TAU * max(0.25, turns) + r1 * TAU) * inv * str * 0.35;
    return H - dirN * along + perp * wig + S * (0.35 * str * inv * rnd);
  }
  // spiral
  vec3 d = H - st;
  float ang = (1.0 - e) * turns * TAU * (0.6 + 0.4 * r1);
  float sc = 1.0 + str * 0.5 * (0.5 + r0 * rnd) * (1.0 - e);
  vec3 q = vec3(rot2(d.xy * sc, ang), d.z * sc);
  return vec3(st.xy + q.xy, st.z + q.z + S.z * str * 0.3 * (1.0 - e));
}
`;

/**
 * The deformer stack, applied in the vertex shader after simulation.
 * Per deformer: A = (type, strength, frequency, amplitude), B = (speed, phase, radius, falloff),
 * C = (direction.xyz, scale), D = (offset.xyz, distortion = domain warp), E = (iterations, 0, 0, 0).
 */
export const GLSL_DEFORM = /* glsl */ `
uniform int uDefN;
uniform vec4 uDefA[${MAX_DEFORMERS}], uDefB[${MAX_DEFORMERS}], uDefC[${MAX_DEFORMERS}], uDefD[${MAX_DEFORMERS}], uDefE[${MAX_DEFORMERS}];

float regionWeight(float d, float R, float fall) {
  return R >= 3.9 ? 1.0 : pow(clamp(1.0 - d / max(R, 1e-3), 0.0, 1.0), max(fall, 0.0));
}

vec3 deformOne(int type, vec3 p, vec3 rn, vec4 A, vec4 B, vec4 C, vec4 D, vec4 E, float t) {
  float s = A.y, f = A.z, amp = A.w;
  float ph = B.y + t * B.x;
  float R = B.z, fall = B.w;
  vec3 o = D.xyz;
  // Distortion warps the space the deformer is evaluated in (a static noise field), so regular waves and falloffs turn organic.
  if (D.w > 1e-4) p += (vnoise3(p * 1.6 + vec3(3.1, 1.7, 5.3)) - 0.5) * D.w * 0.6;
  vec3 dirN = safeNormalize(C.xyz);
  float sc = C.w;
  vec3 off = vec3(0.0);
  vec3 dv = p - o;
  float dist2 = length(dv.xy);
  float dist3 = length(dv);
  vec2 nrm2 = dist2 > 1e-5 ? dv.xy / dist2 : vec2(0.0);
  float w2 = regionWeight(dist2, R, fall);
  float w3 = regionWeight(dist3, R, fall);
  if (type == 0) { off.y = sin(p.x * f + ph) * amp * s; }
  else if (type == 1) { off.x = sin(p.y * f + ph) * amp * s; }
  else if (type == 2) { off.xy = nrm2 * sin(dist2 * f - ph) * amp * s * w2; }
  else if (type == 3) { off.xy = dv.xy * s * dist2 * dist2 * sc * w2; }
  else if (type == 4) {
    float decay = exp(-dist2 * fall * 0.8);
    off.xy = nrm2 * sin(dist2 * f - ph * 2.0) * amp * s * decay;
    off.z = cos(dist2 * f - ph * 2.0) * amp * s * 0.25 * decay;
  }
  else if (type == 5) {
    float a = s * sin(ph) * 1.2 * w2 * (1.0 + f * 0.1 * dist2);
    off.xy = rot2(dv.xy, a) - dv.xy;
  }
  else if (type == 6) { off.xy = -dv.xy * s * w2 * 0.6 * (0.6 + 0.4 * sin(ph)); }
  else if (type == 7) { off.xy = dv.xy * s * w2 * 0.6; }
  else if (type == 8) { off.xy = -dv.xy * s * w2 * 0.5; }
  else if (type == 9) { off.y = -(s * amp * 4.0) * dv.x * dv.x * sc * (0.6 + 0.4 * sin(ph * 0.5)); }
  else if (type == 10) {
    float k = max(abs(s * amp * 2.0 * sc), 0.05);
    float ang = dv.x * k * sign(s == 0.0 ? 1.0 : s);
    float rc = 1.0 / k;
    off.x = sin(ang) * rc - dv.x;
    off.z = (1.0 - cos(ang)) * rc * -1.0;
  }
  else if (type == 11) { off.xy = (vnoise3(vec3(p.xy * f, t * B.x + B.y)).xy - 0.5) * 2.0 * amp * s * w2; }
  else if (type == 12) {
    float scl = f * 0.5, amplitude = 1.0, sum = 0.0;
    vec2 acc = vec2(0.0);
    for (int i = 0; i < 4; i++) {
      if (float(i) >= E.x) break;
      acc += curlNoise(vec3(p.xy * scl, ph * 0.5 + float(i) * 7.3)).xy * amplitude;
      sum += amplitude;
      scl *= 2.0; amplitude *= 0.5;
    }
    off.xy = acc / max(sum, 1e-3) * amp * s * w2;
  }
  else if (type == 13) { off = dirN * s * amp * (0.5 + 0.5 * sin(ph + dot(p, dirN) * f)) * w2; }
  else if (type == 14) { off.xy = dv.xy * w2 * s * 0.8; }
  else if (type == 15) {
    vec3 q = p;
    float steps = max(1.0, E.x);
    for (int i = 0; i < 6; i++) {
      if (float(i) >= steps) break;
      q.xy += curlNoise(vec3(q.xy * f * 0.6, ph * 0.5)).xy * amp * s * 0.35 / steps;
    }
    off.xy = (q.xy - p.xy) * w2;
  }
  else if (type == 16) {
    vec3 wgt = max(abs(C.xyz), vec3(0.0));
    if (wgt.x + wgt.y + wgt.z < 1e-4) wgt = vec3(1.0);
    off = vec3(sin(p.y * f + ph), sin(p.z * f + ph * 1.3 + 1.0), sin(p.x * f + ph * 0.7 + 2.0)) * wgt * amp * s;
  }
  else if (type == 17) { off = safeNormalize(dv) * sin(dist3 * f - ph) * amp * s * w3; }
  else if (type == 18) {
    float a = s * dot(dv, dirN) * (0.8 + 0.2 * sin(ph)) * f * 0.3;
    off = rotAxis(dv, dirN, a) - dv;
  }
  else if (type == 19) {
    off.z = s * amp * dv.y * dv.y * sc * (0.6 + 0.4 * sin(ph * 0.5));
    off.x = -s * amp * 0.4 * dv.y * sin(ph * 0.5) * sc;
  }
  else if (type == 20) {
    float q = dot(dv.xy, dirN.xy) * f * 0.5 + ph * 0.15;
    off.z = amp * s * (abs(fract(q) * 2.0 - 1.0) - 0.5) * 2.0 * w3;
  }
  else if (type == 21) { off = dv * s * w3 * 0.6; }
  else if (type == 22) { off = -dv * s * w3 * 0.5; }
  else if (type == 23) { off = safeNormalize(dv) * s * amp * w3 * (0.5 + 0.5 * sin(ph - dist3 * f)); }
  else if (type == 24) {
    float rad = R * (1.0 + amp * sin(ph));
    vec3 target = o + safeNormalize(dv) * rad;
    off = (target - p) * clamp(s, 0.0, 1.0) * w3;
  }
  else if (type == 25) {
    float perp = length(dv - dirN * dot(dv, dirN));
    float wv = regionWeight(perp, R, fall);
    float a = s * 2.5 * wv * (0.5 + 0.5 * sin(ph * 0.5));
    off = rotAxis(dv, dirN, a) - dv;
  }
  else if (type == 26) { off = (vnoise3(p * f + vec3(0.0, 0.0, t * B.x + B.y)) - 0.5) * 2.0 * amp * s * w3; }
  else if (type == 27) {
    float scl = f * 0.5, amplitude = 1.0, sum = 0.0;
    vec3 acc = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      if (float(i) >= E.x) break;
      acc += curlNoise(p * scl + vec3(ph * 0.5 + float(i) * 7.3)) * amplitude;
      sum += amplitude;
      scl *= 2.0; amplitude *= 0.5;
    }
    off = acc / max(sum, 1e-3) * amp * s * w3;
  }
  else if (type == 28) { off = dirN * s * amp * w3 * (0.5 + 0.5 * sin(ph)); }
  else if (type == 29) {
    for (int k = 0; k < 4; k++) {
      float fk = float(k);
      vec3 pk = o + R * 0.6 * vec3(cos(ph * 0.3 + fk * 1.5708), sin(ph * 0.3 + fk * 1.5708), sin(ph * 0.2 + fk) * 0.5);
      vec3 d = pk - p;
      float wk = regionWeight(length(d), R * 0.7, fall);
      off += d * wk * s * 0.6 * (mod(fk, 2.0) < 0.5 ? 1.0 : -1.0);
    }
  }
  return off;
}

vec3 deformStack(vec3 p, vec3 rn, float t) {
  vec3 q = p;
  for (int i = 0; i < ${MAX_DEFORMERS}; i++) {
    if (i >= uDefN) break;
    q += deformOne(int(uDefA[i].x + 0.5), q, rn, uDefA[i], uDefB[i], uDefC[i], uDefD[i], uDefE[i], t);
  }
  return q;
}
`;

/** Force fields, colliders and pointer interaction, evaluated in the simulation shader. */
export const GLSL_FORCES = /* glsl */ `
uniform int uForceN;
uniform vec4 uFA[${MAX_FORCES}], uFB[${MAX_FORCES}], uFC[${MAX_FORCES}], uFD[${MAX_FORCES}];
uniform int uPtrN;
uniform vec4 uPtr[${MAX_POINTERS}], uPtrV[${MAX_POINTERS}];
uniform vec4 uI0, uI1;
uniform vec4 uBurst[${MAX_BURSTS}];
uniform vec3 uViewDir;

float fieldWeight(float d, float radius, float fall) {
  return pow(clamp(1.0 - d / max(radius, 1e-3), 0.0, 1.0), max(fall, 0.0));
}
float scopeWeight(float d, float radius, float fall) {
  return radius >= 5.9 ? 1.0 : fieldWeight(d, radius, fall);
}

vec3 fieldForce(int i, vec3 pos, vec3 vel, vec3 rn, float t) {
  vec4 A = uFA[i], B = uFB[i], C = uFC[i], D = uFD[i];
  int type = int(A.x + 0.5);
  float strength = A.y * C.w * (1.0 + D.x * sin(t * D.y * TAU + D.z));
  float radius = A.z, fall = A.w;
  vec3 center = B.xyz;
  float speed = B.w;
  vec3 dirN = safeNormalize(C.xyz);
  vec3 d = center - pos;
  float dist = length(d);
  vec3 toward = dist > 1e-5 ? d / dist : vec3(0.0);
  float wLocal = fieldWeight(dist, radius, fall);
  float wScope = scopeWeight(dist, radius, fall);
  if (type == 0) return dirN * strength;
  if (type == 1) return dirN * strength * wScope * (0.55 + 0.45 * vnoise(pos * D.w + vec3(t * speed, 0.0, 0.0))) * (0.7 + 0.6 * rn.x);
  if (type == 2) return toward * strength * wLocal * 4.0;
  if (type == 3) return -toward * strength * wLocal * 4.0;
  if (type == 4) return cross(vel, dirN) * strength * wLocal * 2.0 + cross(dirN, -toward) * strength * wLocal * 0.8;
  if (type == 5) {
    vec3 radial = d - dirN * dot(d, dirN);
    float rl = length(radial);
    vec3 tang = rl > 1e-5 ? cross(dirN, -radial / rl) : vec3(0.0);
    return (tang * 3.0 + radial * 0.4) * strength * wLocal;
  }
  if (type == 6) return dirN * strength * wScope;
  if (type == 7) return curlNoise(pos * D.w + vec3(t * speed * 0.5)) * strength * wScope;
  if (type == 8) {
    vec3 q = pos * D.w * 1.7 + vec3(t * speed * 0.3);
    return (vnoise3(q) - 0.5) * 2.0 * strength * wScope;
  }
  if (type == 9) return -toward * strength * wLocal;
  if (type == 10) {
    float period = fract(t * speed * 0.5 + D.z / TAU);
    return -toward * strength * wLocal * exp(-8.0 * period) * 20.0;
  }
  if (type == 11) {
    vec3 flowV = curlNoise(pos * D.w + vec3(t * speed * 0.2)) * strength;
    return (flowV - vel) * 2.0 * wScope;
  }
  return vec3(0.0);
}

vec3 pointerForce(int i, vec3 pos, vec3 vel, vec3 rn, float t) {
  vec4 P = uPtr[i], V = uPtrV[i];
  int mode = int(uI0.x + 0.5);
  float radius = uI0.y, strength = uI0.z * uI1.y, fall = uI0.w, speed = uI1.x;
  vec3 d = P.xyz - pos;
  float dist = length(d);
  float w = fieldWeight(dist, radius, fall) * P.w;
  if (w <= 0.0) return vec3(0.0);
  vec3 toward = dist > 1e-5 ? d / dist : vec3(0.0);
  if (mode == 0) return toward * strength * w * 8.0;
  if (mode == 1) return -toward * strength * w * 8.0;
  if (mode == 2) return V.xyz * strength * w * 3.0 * speed - toward * strength * w * 2.0;
  if (mode == 3) return V.w > 0.5 ? toward * strength * w * 10.0 - vel * w * 2.0 : vec3(0.0);
  if (mode == 4) return safeNormalize(rn * 2.0 - 1.0) * strength * w * 12.0;
  if (mode == 5) return cross(uViewDir, -toward) * strength * w * 8.0 * speed + toward * strength * w * 1.5;
  if (mode == 6) return cross(vel, uViewDir) * strength * w * 3.0 + cross(uViewDir, -toward) * strength * w * 2.0;
  if (mode == 7) return -toward * sin(dist * 22.0 - t * speed * 9.0) * strength * w * 6.0;
  if (mode == 8) return (vnoise3(pos * 6.0 + vec3(t * speed)) - 0.5) * 2.0 * strength * w * 8.0;
  if (mode == 9) return V.w > 0.5 ? -toward * strength * w * 14.0 : vec3(0.0);
  if (mode == 11) return -toward * strength * w * w * 3.0 + V.xyz * w * strength * 0.8;
  return vec3(0.0);
}
`;
