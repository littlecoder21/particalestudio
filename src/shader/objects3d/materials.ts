/**
 * Materials. Each `kind` is one small GLSL body; a material in the picker is a kind plus default numbers and a tint,
 * so 26 materials cost 13 shaders and an export carries exactly one of them per object.
 */
import { shakeGlsl } from "./shake";
import type { RuntimeProgram } from "./runtime/types";

export const MAPPINGS = ["wrap", "front", "reflect", "inside"] as const;
export type Mapping = (typeof MAPPINGS)[number];
export const MAPPING_LABELS: Record<Mapping, string> = { wrap: "Wrap", front: "Window", reflect: "Reflect", inside: "Inside" };

type Params = [number, number, number, number];

export type MaterialKind =
  | "glass" | "metal" | "jelly" | "fire" | "lava" | "water" | "bubble"
  | "hologram" | "plasma" | "plastic" | "ice" | "neon" | "skin";

interface KindDef {
  labels: [string, string, string, string];
  /** refraction needs the far-side normals */
  back?: boolean;
  add?: boolean;
  shells?: number;
  /** the body reads env(), so reflect mapping is already covered */
  env?: boolean;
  /** vertex displacement in object space; `p` is the position, `n` the normal */
  deform?: string;
  /** displacement after the model transform; `w` is the world position */
  lift?: string;
  /** must define vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres) */
  body: string;
}

const NOISE = /* glsl */`
float hash31(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x){
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float v = 0.0, a = .5; for (int i = 0; i < 4; i++){ v += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return v; }
`;

const VERTEX = (def: KindDef): string => `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aSoft;
uniform mat4 uProj; uniform mat4 uModel;
uniform vec4 uP; uniform vec3 uLag; uniform float uTime; uniform float uShell;
out vec3 vN; out vec3 vW; out vec3 vL; out vec3 vLN;
${NOISE}
void main(){
  vec3 p = aPos; vec3 n = aNor; vec3 d = aSoft;
  vL = p; vLN = n;
${def.deform ?? ""}
  vec4 w = uModel * vec4(p, 1.0);
  vec3 wn = mat3(uModel) * n;
${def.lift ?? ""}
  vW = w.xyz; vN = wn;
  gl_Position = uProj * vec4(w.xyz - vec3(0.0, 0.0, 10.0), 1.0);
}`;

const HEAD = /* glsl */`
precision highp float;
uniform sampler2D uScene; uniform sampler2D uBack; uniform sampler2D uSkin;
uniform mat4 uModel;
uniform vec2 uRes; uniform vec2 uCenter; uniform float uPx; uniform float uTime; uniform float uHot; uniform float uShell;
uniform float uMix; uniform float uScale; uniform vec3 uTint; uniform vec4 uP;
in vec3 vN; in vec3 vW; in vec3 vL; in vec3 vLN;
out vec4 o;
${NOISE}
#if MAP == 0
vec3 skinAt(){
  vec3 w = pow(abs(normalize(vLN)), vec3(4.0));
  w /= w.x + w.y + w.z;
  vec3 q = vL * uScale;
  return texture(uSkin, q.zy + .5).rgb * w.x + texture(uSkin, q.xz + .5).rgb * w.y + texture(uSkin, q.xy + .5).rgb * w.z;
}
#endif
#if MAP == 1
vec3 skinAt(){ return texture(uSkin, (gl_FragCoord.xy - uCenter) / max(uPx * 2.4, 1.0) * uScale + .5).rgb; }
#endif
/* the material's own colour, or the shader skin painted over it */
vec3 paint(vec3 own){
#if MAP == 0 || MAP == 1
  return mix(own, skinAt(), uMix);
#else
  return own;
#endif
}
vec3 studio(vec3 r){
  float a = atan(r.x, r.z);
  float top = smoothstep(0.55, 0.95, r.y) * 0.9;
  float left = smoothstep(0.10, 0.0, abs(r.x + 0.72)) * smoothstep(-0.7, 0.3, r.y);
  float rim = smoothstep(0.05, 0.0, abs(r.x - 0.86)) * 0.7;
  float band = smoothstep(0.35, 1.0, sin(a * 3.0 + r.y * 2.0 + uTime * 0.15)) * 0.08;
  float key = pow(max(dot(r, normalize(vec3(-0.5, 0.6, 0.62))), 0.0), 14.0) * 0.55;
  vec3 cool = vec3(0.25, 0.42, 1.0) * pow(max(dot(r, normalize(vec3(0.75, -0.35, 0.55))), 0.0), 5.0) * 0.45;
  vec3 warm = vec3(1.0, 0.45, 0.25) * pow(max(dot(r, normalize(vec3(-0.8, -0.45, 0.35))), 0.0), 6.0) * 0.35;
  return vec3(top + left + rim + band + key) * vec3(0.96, 0.98, 1.0) + cool + warm;
}
vec3 env(vec3 r){
  vec3 c = studio(r);
#if MAP == 2
  vec3 s = texture(uSkin, vec2(atan(r.x, r.z) * .3183, r.y * .5 + .5) * uScale).rgb;
  c = mix(c, s * .8 + c * .4, uMix);
#endif
  return c;
}
vec3 spectrum(float t){ return clamp(vec3(1.5 - abs(t * 4.0 - 1.0), 1.5 - abs(t * 4.0 - 2.0), 1.5 - abs(t * 4.0 - 3.0)), 0.0, 1.0); }
float grainAt(){ return fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453); }
/* two-surface refraction of whatever is already on stage */
vec3 refracted(vec3 N, vec3 V, vec2 uv, float ior, float disp, float rough){
  vec3 B = normalize(texture(uBack, uv).xyz * 2.0 - 1.0);
  vec3 acc = vec3(0.0), sum = vec3(0.0);
  float jitter = grainAt();
  for (int i = 0; i < 9; i++){
    float t = float(i) / 8.0, k = ior + disp * t;
    vec3 r1 = refract(V, N, 1.0 / k);
    vec3 r2 = refract(r1, -B, k);
    if (dot(r2, r2) < 0.01) r2 = reflect(r1, -B);
    vec2 off = (r1.xy * 0.5 + r2.xy * 0.45) * uPx * 1.1 / uRes;
    float a = (t * 9.0 + jitter) * 2.399;
    off += vec2(cos(a), sin(a)) * sqrt(fract(t * 3.7 + jitter)) * uPx * 0.3 * rough / uRes;
    vec3 w = spectrum(t) + 0.02;
    acc += texture(uScene, clamp(uv + off, 0.0, 1.0)).rgb * w;
    sum += w;
  }
  return acc / sum + pow(1.0 - abs(B.z), 4.0) * 0.12;
}
`;

const MAIN = /* glsl */`
void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(vW - vec3(0.0, 0.0, 10.0));
  float facing = max(dot(-V, N), 0.0);
  float fres = pow(1.0 - facing, 3.0);
  vec3 col = shade(N, V, uv, facing, fres);
#ifndef GLOWS
  if (uShell <= 0.0) {
  #if MAP == 2
    #ifndef USES_ENV
    col = mix(col, env(reflect(V, N)), uMix * (.22 + .7 * fres));
    #endif
  #endif
  #if MAP == 3
    vec3 r = refract(V, N, .75);
    vec3 s = texture(uSkin, (vL.xy + r.xy * .7) * uScale + .5).rgb;
    col = mix(col, s * 1.1 + col * .45, uMix * smoothstep(0.0, .85, facing));
  #endif
    col += uHot * (fres * .6 + .035);
  }
#endif
  o = vec4(col, 1.0);
}
`;

const WOBBLE = `
  float e = length(uLag);
  p -= uLag * dot(p, p) * uP.x * 1.7;
  p += d * sin(uTime * (3.0 + uP.w * 8.0) + p.y * 9.0 + p.x * 6.0) * (.01 + e * .14) * uP.x;`;

export const KINDS: Record<MaterialKind, KindDef> = {
  glass: {
    labels: ["Refraction", "Dispersion", "Frost", "Tint"],
    back: true,
    env: true,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 col = refracted(N, V, uv, 1.05 + uP.x * .65, .015 + uP.y * .22, uP.z) * .95;
  col *= mix(vec3(1.0), uTint * 1.15, uP.w);
  col *= paint(vec3(1.0)) * 1.05;
  col += paint(vec3(0.0)) * .22;
  col += env(reflect(V, N)) * (.55 + fres * .8) + vec3(.018, .022, .032) * (.6 + N.y * .4 - N.x * .3);
  vec3 iris = .5 + .5 * cos(6.2831 * (facing * 1.3 + vec3(0.0, .33, .67)));
  col += fres * iris * (.15 + uP.y * .5) + fres * .15;
  col += uTint * uP.w * (.07 + fres * .45 + .1 * max(dot(N, normalize(vec3(-.45, .65, .6))), 0.0));
  col += uP.z * (.04 + grainAt() * .03);
  return col;
}`,
  },
  metal: {
    labels: ["Roughness", "Brushed", "Iridescence", "Brightness"],
    env: true,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 bent = normalize(N + mat3(uModel) * vL / max(length(uModel[0].xyz), .001) * .5);
  vec3 R = reflect(V, bent);
  float line = noise(vec3(vL.y * 110.0, vL.x * 4.0, vL.z * 4.0)) - .5;
  R = normalize(R + vec3(0.0, line, line * .3) * uP.y * .9);
  vec3 e = env(R);
  for (int i = 0; i < 4; i++){
    float a = float(i) * 1.5708 + grainAt() * 1.5;
    e += env(normalize(R + vec3(cos(a), sin(a), 0.0) * uP.x * .65));
  }
  e /= 5.0;
  float sky = smoothstep(.5 - .14 - uP.x * .4, .5 + .14 + uP.x * .4, R.y * .5 + .5);
  vec3 base = paint(uTint);
  float box = smoothstep(.3, .22 - uP.x * .2, abs(R.x + .25)) * smoothstep(.17, .11 - uP.x * .2, abs(R.y - .38));
  float floorLine = smoothstep(.22 + uP.x * .3, 0.0, abs(R.y + .06));
  vec3 col = base * (mix(vec3(.04, .045, .065), vec3(.42, .47, .58), sky) * (1.0 - floorLine * .75) + e * 1.15 + box * .65);
  col += base * texture(uScene, clamp(uv + R.xy * uPx * 1.4 / uRes, 0.0, 1.0)).rgb * .18 * (1.0 - uP.x);
  vec3 iris = .5 + .5 * cos(6.2831 * (facing * 1.2 + vec3(0.0, .33, .67)));
  col *= mix(vec3(1.0), iris * 1.7, uP.z);
  return col * (.5 + uP.w) + fres * .4;
}`,
  },
  jelly: {
    labels: ["Wobble", "Clarity", "Glow", "Speed"],
    deform: WOBBLE,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 base = paint(uTint);
  vec3 r = refract(V, N, .82);
  vec3 bg = texture(uScene, clamp(uv + r.xy * uPx * .8 / uRes, 0.0, 1.0)).rgb;
  vec3 L = normalize(vec3(-.45, .65, .6));
  float body = .62 + .6 * max(dot(N, L), 0.0);
  vec3 col = mix(bg * base * 1.4, base * body, pow(facing, .6) * (1.0 - uP.y * .85) + .12);
  col += base * pow(1.0 - facing, 2.0) * (.25 + uP.z);
  col += base * (noise(vL * 4.0 + uTime * .25) - .45) * .25;
  col += smoothstep(.8, .86, noise(vL * 15.0)) * .14;
  col += pow(max(dot(N, normalize(L - V)), 0.0), 70.0) * .95;
  return col + env(reflect(V, N)) * (.1 + fres * .55);
}`,
  },
  fire: {
    labels: ["Flame height", "Turbulence", "Intensity", "Speed"],
    shells: 5,
    deform: `
  float flame = noise(p * 4.0 - vec3(0.0, uTime * (1.5 + uP.w * 3.0), 0.0));
  p += d * uShell * (.03 + .16 * flame) * (.3 + uP.x);`,
    lift: `
  w.y += uShell * uShell * max(0.0, normalize(wn).y + .6) * flame * flame * uP.x * 1.3 * length(uModel[0].xyz);`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float t = uTime * (.6 + uP.w * 2.2);
  vec3 q = vL * (2.6 + uP.y * 3.0) - vec3(0.0, t * 1.7, 0.0);
  float n = fbm(q + fbm(q * 1.6 + t * .3) * (.4 + uP.y * 1.6));
  vec3 hot = paint(uTint);
  vec3 light = mix(hot, vec3(1.0), .62);
  if (uShell > 0.0){
    float a = smoothstep(.4 + uShell * .2, .78 + uShell * .1, n) * smoothstep(0.0, .5, facing) * (1.0 - uShell * .65);
    return mix(hot, light, smoothstep(.6, .85, n) * (1.0 - uShell)) * a * (.45 + uP.z);
  }
  vec3 col = mix(hot * .06, hot, smoothstep(.28, .62, n));
  col = mix(col, light, smoothstep(.55, .8, n));
  return (col + hot * pow(1.0 - facing, 2.0) * 1.1) * (.55 + uP.z * .8);
}`,
  },
  lava: {
    labels: ["Cracks", "Heat", "Rock bumps", "Flow"],
    deform: `
  p += d * (noise(p * 7.0) - .5) * .07 * uP.z;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float t = uTime * (.02 + uP.w * .18);
  vec3 q = vL * (2.5 + uP.x * 5.0);
  float n = fbm(q + vec3(0.0, -t, t * .7));
  float crack = 1.0 - smoothstep(0.0, .075, abs(n - .47));
  float pool = smoothstep(.56, .78, noise(q * .6 + t * 2.0));
  float h = fbm(vL * 10.0);
  vec3 bump = normalize(N - vec3(dFdx(h), dFdy(h), 0.0) * 14.0 * uP.z);
  float lit = max(dot(bump, normalize(vec3(-.45, .65, .6))), 0.0);
  vec3 rock = paint(vec3(.11, .07, .06)) * (.3 + .9 * lit);
  float heat = clamp(crack + pool * .6, 0.0, 1.0);
  vec3 glow = uTint * (1.0 + uP.y * 1.6) + vec3(1.0, .8, .35) * pow(heat, 3.0) * uP.y;
  return mix(rock, glow, heat) + uTint * fres * .7;
}`,
  },
  water: {
    labels: ["Ripples", "Refraction", "Sparkle", "Speed"],
    back: true,
    deform: `
  float t = uTime * (1.0 + uP.w * 4.0);
  p += d * sin(p.y * 13.0 + t) * sin(p.x * 11.0 - t * .8) * sin(p.z * 12.0 + t * 1.2) * .045 * uP.x;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float t = uTime * (.4 + uP.w * 1.8);
  vec3 q = vL * 4.5;
  vec3 g = vec3(noise(q + vec3(t, 0.0, 0.0)), noise(q + vec3(7.0, t, 3.0)), noise(q + vec3(2.0, 5.0, t))) - .5;
  vec3 M = normalize(N + g * uP.x * .9);
  vec3 col = refracted(M, V, uv, 1.1 + uP.y * .45, .012, 0.0);
  col *= mix(vec3(1.0), paint(uTint) * 1.25, .6);
  col += env(reflect(V, M)) * (.3 + fres * .9);
  col += pow(noise(q * 2.6 + t * 1.5), 8.0) * uP.z * 2.0;
  return col + paint(uTint) * (fres * .45 + .07 + .08 * max(dot(M, normalize(vec3(-.45, .65, .6))), 0.0));
}`,
  },
  bubble: {
    labels: ["Film colour", "Swirl", "Shine", "Wobble"],
    env: true,
    deform: `
  p += d * sin(uTime * 2.2 + p.y * 6.0 + p.x * 4.0) * (.008 + length(uLag) * .12) * uP.w * 2.0;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float t = uTime * .18;
  vec3 q = vL * 2.1;
  float film = fbm(q + vec3(t, -t * .7, t * .4) + fbm(q * 1.5 - t) * uP.y * 2.4);
  vec3 tone = .5 + .5 * cos(6.2831 * (film * (1.2 + uP.x * 2.6) + facing * 1.4 + vec3(0.0, .33, .67)));
  float edge = pow(1.0 - facing, 2.0);
  vec3 col = texture(uScene, clamp(uv - N.xy * uPx * .06 / uRes, 0.0, 1.0)).rgb * .96;
  col += paint(tone) * (edge * .85 + .09) * (.35 + uP.x);
  col += env(reflect(V, N)) * (.16 + fres) * (.3 + uP.z * 1.3);
  return col;
}`,
  },
  hologram: {
    labels: ["Scanlines", "Flicker", "Edge light", "Speed"],
    add: true,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float line = .5 + .5 * sin(vW.y * (35.0 + uP.x * 130.0) - uTime * (2.0 + uP.w * 9.0));
  float flicker = 1.0 - uP.y * .6 * step(.86, hash31(vec3(floor(uTime * 16.0), 1.0, 2.0)));
  vec3 base = paint(uTint);
  float wire = smoothstep(.93, 1.0, max(abs(sin(vL.x * 24.0)), abs(sin(vL.y * 24.0))));
  float sweep = smoothstep(.06, 0.0, abs(fract(vL.y * .7 - uTime * .25) - .5));
  float edge = pow(1.0 - facing, 1.7) * (.6 + uP.z * 1.2);
  return base * (edge + line * .14 + wire * .17 + sweep * .3 + .03) * flicker;
}`,
  },
  plasma: {
    labels: ["Scale", "Arc width", "Glow", "Speed"],
    shells: 1,
    deform: `
  p += d * uShell * .09;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float t = uTime * (.2 + uP.w * 1.4);
  vec3 q = vL * (1.8 + uP.x * 4.0);
  float n = fbm(q + vec3(t, t * .6, -t));
  vec3 base = paint(uTint);
  if (uShell > 0.0) return base * pow(facing, 2.0) * uP.z * .45;
  float arc = pow(max(1.0 - abs(fbm(q * 1.7 - t + n * 2.4) - .47) * 2.4, 0.0), 6.0 + (1.0 - uP.y) * 16.0);
  return base * (arc * 1.9 + pow(1.0 - facing, 2.0) * (.5 + uP.z) + .07) + arc * arc * .65;
}`,
  },
  plastic: {
    labels: ["Gloss", "Rim light", "Pearl", "Softness"],
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 base = paint(uTint);
  vec3 iris = .5 + .5 * cos(6.2831 * (facing * .9 + N.y * .25 + vec3(0.0, .33, .67)));
  base = mix(base, base * .55 + iris * .5, uP.z);
  vec3 L = normalize(vec3(-.45, .65, .6));
  float soft = uP.w * .7;
  float d = max((dot(N, L) + soft) / (1.0 + soft), 0.0);
  float fill = max(dot(N, normalize(vec3(.8, -.2, .35))), 0.0);
  vec3 col = base * (.16 + .82 * d) + base * vec3(.4, .5, .9) * fill * .25;
  col += pow(max(dot(N, normalize(L - V)), 0.0), mix(8.0, 190.0, uP.x)) * uP.x * .9;
  col += env(reflect(V, N)) * (fres * .8 + .03) * uP.x;
  return col + mix(base, vec3(1.0), .5) * pow(1.0 - facing, 3.0) * uP.y;
}`,
  },
  ice: {
    labels: ["Facets", "Cracks", "Frost", "Tint"],
    back: true,
    deform: `
  p += d * (noise(p * 6.0) - .5) * .06 * uP.x;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 g = vec3(noise(vL * 6.0), noise(vL * 6.0 + 3.0), noise(vL * 6.0 + 9.0)) - .5;
  vec3 M = normalize(N + g * uP.x * 1.1);
  vec3 col = refracted(M, V, uv, 1.31, .03, uP.z);
  col *= mix(vec3(1.0), paint(uTint) * 1.2, uP.w);
  float vein = (1.0 - smoothstep(0.0, .022, abs(noise(vL * 5.5) - .5))) * smoothstep(.3, .7, noise(vL * 2.3 + 4.0));
  col += vein * uP.y * .7;
  col += env(reflect(V, M)) * (.35 + fres * .9);
  float snow = smoothstep(.4, .85, fbm(vL * 9.0) + fres * .4);
  return col + snow * uP.z * .4 + fres * vec3(.5, .7, .9) * .5;
}`,
  },
  neon: {
    labels: ["Edge width", "Glow", "Pulse", "Core"],
    shells: 3,
    deform: `
  p += d * uShell * .11;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  float beat = 1.0 + uP.z * .4 * sin(uTime * 3.0 + vL.y * 5.0);
  vec3 base = paint(uTint);
  if (uShell > 0.0) return base * pow(facing, 2.0) * uP.y * .42 * (1.1 - uShell) * beat;
  float rim = pow(1.0 - facing, mix(4.5, 1.0, uP.x));
  return (base * (rim * (1.4 + uP.y * 1.7) + uP.w * .55 + .05) + rim * rim * .65) * beat;
}`,
  },
  skin: {
    labels: ["Lighting", "Gloss", "Reflection", "Wobble"],
    env: true,
    deform: `
  p -= uLag * dot(p, p) * uP.w * 1.7;`,
    body: /* glsl */`
vec3 shade(vec3 N, vec3 V, vec2 uv, float facing, float fres){
  vec3 L = normalize(vec3(-.45, .65, .6));
  vec3 base = paint(uTint);
  vec3 col = base * mix(1.0, .25 + .95 * max(dot(N, L), 0.0), uP.x);
  col += pow(max(dot(N, normalize(L - V)), 0.0), 50.0) * uP.y;
  return col + env(reflect(V, N)) * (fres * 1.1 + .04) * uP.z;
}`,
  },
};

export interface MaterialDef {
  id: string;
  name: string;
  kind: MaterialKind;
  tint: string;
  params: Params;
  /** two colours for the picker swatch */
  swatch: [string, string];
}

const mat = (id: string, name: string, kind: MaterialKind, tint: string, params: Params, swatch: [string, string]): MaterialDef =>
  ({ id, name, kind, tint, params, swatch });

export const MATERIALS: MaterialDef[] = [
  mat("glass", "Clear Glass", "glass", "#cfe4ff", [0.45, 0.2, 0, 0.15], ["#e9f4ff", "#3b4860"]),
  mat("prism", "Prism Glass", "glass", "#ffffff", [0.6, 1, 0, 0], ["#ff6ad5", "#5ee0ff"]),
  mat("frost", "Frosted Glass", "glass", "#e8f1ff", [0.4, 0.15, 0.85, 0.2], ["#dfe6ee", "#8a95a8"]),
  mat("ruby", "Ruby Glass", "glass", "#ff2e55", [0.55, 0.35, 0, 0.85], ["#ff5c7a", "#4a0416"]),
  mat("emerald", "Emerald Glass", "glass", "#25d991", [0.55, 0.35, 0, 0.85], ["#5fe9b0", "#03402a"]),
  mat("chrome", "Chrome", "metal", "#dfe4ee", [0.02, 0, 0, 0.6], ["#ffffff", "#2b303c"]),
  mat("gold", "Gold", "metal", "#ffc24a", [0.16, 0, 0, 0.6], ["#ffe29a", "#7a4a05"]),
  mat("copper", "Copper", "metal", "#f08a5d", [0.22, 0.15, 0, 0.55], ["#ffc3a0", "#6a2810"]),
  mat("steel", "Brushed Steel", "metal", "#b9c2d0", [0.45, 0.9, 0, 0.6], ["#d5dbe6", "#5a6274"]),
  mat("oil", "Oil Metal", "metal", "#9aa3c4", [0.08, 0, 0.85, 0.65], ["#7af0d0", "#9a3cc8"]),
  mat("jelly", "Jelly", "jelly", "#ff4f9a", [0.7, 0.55, 0.35, 0.4], ["#ff9cc6", "#b0105a"]),
  mat("slime", "Slime", "jelly", "#7dff3a", [1, 0.25, 0.3, 0.3], ["#c9ff8a", "#2a7a00"]),
  mat("honey", "Honey Gummy", "jelly", "#ffa51f", [0.45, 0.8, 0.25, 0.2], ["#ffd47a", "#a85a00"]),
  mat("fire", "Fire", "fire", "#ff6a10", [0.65, 0.55, 0.6, 0.5], ["#ffd24a", "#c21500"]),
  mat("blueflame", "Blue Flame", "fire", "#1f7bff", [0.55, 0.45, 0.55, 0.6], ["#a8e6ff", "#0a2fd0"]),
  mat("lava", "Lava", "lava", "#ff4a08", [0.35, 0.6, 0.6, 0.45], ["#ff8a1a", "#1c0a06"]),
  mat("water", "Water", "water", "#7cc8ff", [0.6, 0.5, 0.45, 0.45], ["#bfeaff", "#0a5a9a"]),
  mat("ice", "Ice", "ice", "#b8e4ff", [0.5, 0.6, 0.3, 0.5], ["#f0faff", "#5a9ac8"]),
  mat("bubble", "Soap Bubble", "bubble", "#ffffff", [0.55, 0.55, 0.55, 0.6], ["#ffd1f0", "#6ae0ff"]),
  mat("hologram", "Hologram", "hologram", "#35e6ff", [0.4, 0.35, 0.6, 0.4], ["#7af6ff", "#052a3a"]),
  mat("plasma", "Plasma", "plasma", "#a45cff", [0.35, 0.45, 0.6, 0.45], ["#d9b3ff", "#2a0a6a"]),
  mat("neon", "Neon", "neon", "#ff2fd0", [0.55, 0.75, 0.35, 0.25], ["#ff7ae0", "#18001a"]),
  mat("plastic", "Glossy Plastic", "plastic", "#ff5a36", [0.85, 0.2, 0, 0.25], ["#ff9a80", "#b02408"]),
  mat("clay", "Matte Clay", "plastic", "#d9a27e", [0.08, 0.18, 0, 0.8], ["#ecc3a6", "#8a5a3c"]),
  mat("pearl", "Pearl", "plastic", "#f1ece6", [0.75, 0.45, 0.7, 0.6], ["#ffffff", "#c8b8e0"]),
  mat("shader", "Pure Shader", "skin", "#8a7bd6", [0.45, 0.35, 0.5, 0], ["#bd9cff", "#4fd9c9"]),
];

export const MATERIAL_MAP: Record<string, MaterialDef> = Object.fromEntries(MATERIALS.map((m) => [m.id, m]));

const cache = new Map<string, RuntimeProgram>();

/** The final shader pair for one kind. `mapping` is null when the object has no skin. */
export function materialProgram(kind: MaterialKind, mapping: Mapping | null): RuntimeProgram {
  const key = `${kind}:${mapping ?? "none"}`;
  let program = cache.get(key);
  if (program) return program;
  const def = KINDS[kind];
  const defines = [
    `#define MAP ${mapping ? MAPPINGS.indexOf(mapping) : -1}`,
    def.add ? "#define GLOWS" : "",
    def.env ? "#define USES_ENV" : "",
  ].filter(Boolean).join("\n");
  program = {
    vs: shakeGlsl(VERTEX(def)),
    fs: shakeGlsl(`#version 300 es\n${defines}\n${HEAD}\n${def.body}\n${MAIN}`),
    back: def.back ? 1 : 0,
    add: def.add ? 1 : 0,
    shells: def.shells ?? 0,
  };
  cache.set(key, program);
  return program;
}
