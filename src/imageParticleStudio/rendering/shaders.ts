/** GLSL ES 3.00 sources for every program the renderer uses. */
import { GLSL_COMMON, GLSL_DEFORM, GLSL_FORCES, GLSL_FORMATION, GLSL_HOME, GLSL_STYLE, MAX_BURSTS, MAX_FORCES, MAX_POINTERS } from "./shaderChunks";

/* ───────────────────────────── simulation (transform feedback) ───────────────────────────── */

export const SIM_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec4 aPos; in vec4 aR; in vec4 aN;
in vec4 bPos; in vec4 bR; in vec4 bN;
in vec4 sPos; in vec4 sVel;
out vec4 oPos; out vec4 oVel;

uniform float uDt, uTime, uInit, uProgress, uRecovery;
uniform vec4 uFormA, uFormB, uFormC, uFormD, uEnv;
uniform vec4 uMorph, uPhys, uPhys2;
${GLSL_COMMON}
${GLSL_HOME}
${GLSL_FORMATION}
${GLSL_FORCES}

void main() {
  vec3 H = homeOf(aPos, aR);
  float luma = aN.w, depth = aPos.z, group = aN.z, edge = aR.w;
  if (uMorph.x > 0.0005) {
    vec3 HB = homeOf(bPos, bR);
    float art = uMorph.y;
    float mt = clamp(uMorph.x * (1.0 + 0.5 * art) - 0.5 * art * aR.x, 0.0, 1.0);
    mt = mt * mt * (3.0 - 2.0 * mt);
    float bulge = sin(PI * mt);
    vec3 d = HB - H;
    H = mix(H, HB, mt);
    int path = int(uMorph.z + 0.5);
    if (path == 1) {
      vec2 pp = normalize(vec2(-d.y, d.x) + vec2(1e-5));
      H.xy += pp * bulge * art * length(d.xy) * 0.5 * (aR.z * 2.0 - 0.6);
    } else if (path == 2) {
      H.xy = rot2(H.xy - uXf.xy, bulge * art * PI * (0.5 + aR.y)) + uXf.xy;
    } else if (path == 3) {
      H += scatterVec(0.0, aR.xyz, 1.0) * bulge * art * 1.2;
    }
    luma = mix(aN.w, bN.w, mt); depth = mix(aPos.z, bPos.z, mt); group = aN.z; edge = mix(aR.w, bR.w, mt);
  }
  float e = localProgress(uProgress, aR.xyz, H, luma, depth, group, edge);
  vec3 T = formationTarget(e, H, aR.xyz);
  if (uInit > 0.5) { oPos = vec4(T, e); oVel = vec4(0.0); return; }

  vec3 pos = sPos.xyz, vel = sVel.xyz;
  float dt = uDt;
  float stiff = uPhys.x * uRecovery;
  float fs = uPhys2.w;
  int imode = int(uI0.x + 0.5);
  if (imode == 10) {
    float rec = 0.0;
    for (int i = 0; i < ${MAX_POINTERS}; i++) {
      if (i >= uPtrN) break;
      rec = max(rec, fieldWeight(length(uPtr[i].xyz - pos), uI0.y, uI0.w) * uPtr[i].w);
    }
    stiff *= 1.0 + 14.0 * rec * uI0.z;
    vel *= 1.0 - 0.25 * rec;
  }
  vec3 acc = (T - pos) * stiff - vel * uPhys.y;
  if (uPhys2.z > 0.5) {
    for (int i = 0; i < ${MAX_FORCES}; i++) {
      if (i >= uForceN) break;
      acc += fieldForce(i, pos, vel, aR.xyz, uTime) * fs;
    }
  }
  if (imode != 10) {
    for (int i = 0; i < ${MAX_POINTERS}; i++) {
      if (i >= uPtrN) break;
      acc += pointerForce(i, pos, vel, aR.xyz, uTime) * fs;
    }
  }
  for (int b = 0; b < ${MAX_BURSTS}; b++) {
    vec4 B = uBurst[b];
    if (B.w < 0.0) continue;
    vec3 d = pos - B.xyz;
    float w = fieldWeight(length(d), uI0.y * 1.8, uI0.w);
    acc += safeNormalize(d + (aR.xyz - 0.5) * 0.25) * uI0.z * uI1.y * w * exp(-B.w * 5.0) * 26.0 * fs;
  }
  vel += acc * dt;
  if (uPhys2.z > 0.5) {
    vel *= exp(-uPhys.z * dt);
    vel /= 1.0 + uPhys.w * length(vel) * dt;
  }
  float sp = length(vel);
  if (sp > uPhys2.x) vel *= uPhys2.x / sp;
  pos += vel * dt;

  if (uPhys2.z > 0.5) {
    for (int i = 0; i < ${MAX_FORCES}; i++) {
      if (i >= uForceN) break;
      int type = int(uFA[i].x + 0.5);
      if (type == 12) {
        vec3 n = safeNormalize(uFC[i].xyz);
        float d = dot(pos - uFB[i].xyz, n);
        if (d < 0.0) {
          pos -= n * d;
          float vn = dot(vel, n);
          if (vn < 0.0) vel -= (1.0 + uPhys2.y) * vn * n;
          vel -= (vel - n * dot(vel, n)) * min(1.0, uPhys.w * dt * 4.0);
        }
      } else if (type == 13) {
        vec3 dv = pos - uFB[i].xyz;
        float dist = length(dv);
        float R = uFA[i].z;
        if (dist < R) {
          vec3 n = dist > 1e-5 ? dv / dist : vec3(0.0, 1.0, 0.0);
          pos = uFB[i].xyz + n * R;
          float vn = dot(vel, n);
          if (vn < 0.0) vel -= (1.0 + uPhys2.y) * vn * n;
        }
      }
    }
  }
  if (any(isnan(pos)) || any(isinf(pos)) || any(isnan(vel))) { pos = T; vel = vec3(0.0); }
  oPos = vec4(pos, e);
  oVel = vec4(vel, 0.0);
}
`;

export const SIM_FS = /* glsl */ `#version 300 es
precision mediump float;
out vec4 c;
void main() { c = vec4(0.0); }
`;

export const SIM_VARYINGS = ["oPos", "oVel"];

/* ───────────────────────────── particle rendering ───────────────────────────── */

export const PARTICLE_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec4 aPos; in vec4 aR; in vec4 aN; in vec4 aCol;
in vec4 bPos; in vec4 bR; in vec4 bN; in vec4 bCol;
in vec4 sPos; in vec4 sVel;

uniform mat4 uViewProj, uView;
uniform vec3 uViewDir;
uniform vec4 uCam;       // ortho(1)/persp(0), pixels per world unit, camera distance, dpr
uniform vec2 uViewport;
uniform float uTime, uSpacing, uFade;
uniform vec4 uXf;        // layer position + scale
uniform vec4 uAppA, uAppE;
uniform vec4 uMotA, uMotB, uMotC;
uniform vec4 uDisp, uDispB;
uniform vec4 uLightA, uLightB;
uniform vec3 uLightColor;
uniform vec4 uMorph;     // blend, colourFollow, depth strength, depth invert
uniform vec4 uFog;       // amount, start, end, -
uniform vec4 uDispD;     // animate, style, cycle, wave
uniform vec4 uDispE;     // delay, build-up, gather, use area
uniform sampler2D uAreaTex;
uniform vec3 uFogColor;
${GLSL_COMMON}
${GLSL_DEFORM}
${GLSL_STYLE}

out vec4 vColor;
out vec4 vS0;   // shape, aspect, angle, softness
out vec4 vS1;   // sharpness, glow, glowRadius, stretch
out float vSeed;

void main() {
  vec3 p = sPos.xyz;
  vec3 vel = sVel.xyz;
  float e = sPos.w;
  float m = uMorph.x;
  vec4 col = aCol;
  float sizeIn = aPos.w, edgeV = aR.w, luma = aN.w, depthRaw = aPos.z;
  vec2 grad = aN.xy;
  if (m > 0.0005) {
    float ct = mix(step(0.5, m), m, uMorph.y);
    col = mix(aCol, bCol, ct);
    sizeIn = mix(aPos.w, bPos.w, m); edgeV = mix(aR.w, bR.w, m); luma = mix(aN.w, bN.w, m);
    depthRaw = mix(aPos.z, bPos.z, m); grad = mix(aN.xy, bN.xy, m);
  }
  float alphaMul = 1.0;
  float sizeMul = 1.0;

  // Directional edge dispersion: the image dissolves into dust towards one side, strongest at the subject boundary.
  if (uDisp.x > 0.001) {
    vec2 dir = vec2(cos(uDisp.y), sin(uDisp.y));
    float L = max(0.2, abs(uDispC.x * dir.x) + abs(dir.y)) * uXf.w;
    float f = dot(p.xy - uXf.xy, dir) / L * 0.5 + 0.5;
    float w;
    if (uDispE.w > 0.5) {
      // A chosen area (side / circle / painted) replaces the directional gate.
      vec2 ip = m > 0.0005 ? mix(aPos.xy, bPos.xy, m) : aPos.xy;
      w = textureLod(uAreaTex, vec2(ip.x / (2.0 * max(uDispC.x, 0.05)) + 0.5, 0.5 - ip.y * 0.5), 0.0).r;
    } else {
      w = smoothstep(uDisp.w, 1.0, f);
    }
    w *= mix(1.0, 0.15 + 0.85 * edgeV, uDispB.x);
    float spread = uDisp.z;
    w = clamp((w - aR.x * spread * 0.55) / max(1.0 - spread * 0.55, 0.15), 0.0, 1.0);
    w = w * w * (3.0 - 2.0 * w) * uDisp.x;
    vec2 perp = vec2(-dir.y, dir.x);
    float dist = uDispB.w;

    if (uDispD.x < 0.5) {
      // Still break-up.
      vec2 nz = (vnoise3(vec3(p.xy * 2.2, aR.z * 9.0 + uTime * 0.12)).xy - 0.5) * 2.0;
      vec2 move = dir * dist * w * (0.2 + 1.15 * aR.y * aR.y) + perp * (aR.z * 2.0 - 1.0) * spread * dist * w * 0.5 + nz * uDispB.y * w * dist * 0.45;
      move *= 1.0 + 0.1 * sin(uTime * 0.55 + aR.x * TAU) * w;
      p.xy += move;
      p.z += (aR.z - 0.5) * w * dist * 0.3 * uDispC.y;
      alphaMul *= 1.0 - uDispB.z * w;
      sizeMul *= 1.0 - 0.3 * w;
    } else if (w > 0.0005) {
      // Animated break-up. Closed form in time, like the emitter: each dispersing particle leaves its place in the picture,
      // travels, vanishes and is reborn there, for ever. No simulation state, so scrubbing and exports agree exactly.
      int style = int(uDispD.y + 0.5);
      bool gather = uDispE.z > 0.5;
      float cycle = max(uDispD.z, 0.2);
      float t = uTime - uDispE.x;
      float ramp = uDispE.y;
      float h1 = hash13(aR.xyz * 113.7 + 0.31), h2 = hash13(aR.zxy * 71.3 + 5.7);
      float fc = clamp(f, 0.0, 1.0);
      float travel = 0.0, k = 0.0, shown = 1.0;
      float ry = aR.y, rz = aR.z;
      if (style == 2) {
        // Breathe: the whole area dissolves and re-forms, the facing edge first.
        float phase = t / cycle - ((1.0 - fc) * uDispD.w * 0.5 + h1 * 0.04);
        float grow = ramp > 1e-3 ? smoothstep(0.0, ramp, t) : step(0.0, t);
        w *= phase > 0.0 ? grow * (0.5 - 0.5 * cos(phase * TAU)) : 0.0;
        travel = 1.0;
      } else {
        float life = style == 0 ? cycle * (0.7 + 0.6 * h2) : cycle;
        float ph = style == 0 ? h1 * life : ((1.0 - fc) * uDispD.w + h1 * 0.08) * cycle;
        float x = (t - ph) / life;
        k = floor(x);
        float u = x - k;
        // The amount of each journey is decided when it starts, so the break-up grows without any particle jumping.
        float birth = ph + k * life;
        w *= k < 0.0 ? 0.0 : (ramp > 1e-3 ? smoothstep(0.0, ramp, birth + 0.15 * ramp) : 1.0);
        if (style == 0) {
          travel = gather ? 1.0 - u : u;
          shown = smoothstep(0.0, 0.07, travel) * (1.0 - smoothstep(0.6, 1.0, travel));
        } else {
          // Gust: a journey, then a rest at home while the next front crosses the picture.
          float go = u / 0.78, rest = clamp((u - 0.78) / 0.22, 0.0, 1.0);
          if (go < 1.0) {
            travel = gather ? 1.0 - go : go;
            shown = gather ? smoothstep(0.0, 0.4, go) : 1.0 - smoothstep(0.6, 1.0, go);
          } else {
            travel = 0.0;
            shown = gather ? 1.0 - smoothstep(0.4, 1.0, rest) : smoothstep(0.0, 1.0, rest);
          }
        }
        ry = hash13(vec3(aR.xy * 53.1, k + 3.0));
        rz = hash13(vec3(aR.zy * 29.7, k + 11.0));
      }
      float s = travel * (0.55 + 0.45 * travel);
      float boost = style == 2 ? 1.0 : 1.6;
      vec2 move = dir * dist * w * (0.2 + 1.15 * ry * ry) * boost + perp * (rz * 2.0 - 1.0) * spread * dist * w * 0.7;
      move *= s;
      vec2 nz = (vnoise3(vec3((p.xy + move) * 2.2, uTime * 0.22 + 3.0)).xy - 0.5) * 2.0;
      move += nz * uDispB.y * w * dist * 0.6 * s;
      p.xy += move;
      p.z += (rz - 0.5) * w * dist * 0.3 * s * uDispC.y;
      // Only particles that really travel fade: the intact part of the picture never flickers.
      alphaMul *= mix(1.0, shown, smoothstep(0.02, 0.2, w)) * (1.0 - uDispB.z * w * s);
      sizeMul *= 1.0 - 0.3 * w * s;
    }
  }

  // Micro-motion: independent, subtle life layered over the formed image.
  if (uMotA.x > 0.0005) {
    float t = uTime * uMotA.y;
    vec3 q = vec3(p.xy * uMotA.z * 1.8, aR.x * 10.0);
    vec3 mv = curlNoise(q + vec3(0.0, 0.0, t * 0.4)) * 0.018 * uMotB.w;
    mv += vec3(sin(t * 1.7 + aR.x * TAU), cos(t * 1.3 + aR.y * TAU), sin(t * 0.9 + aR.z * TAU)) * 0.008 * uMotB.x;
    mv += (vnoise3(vec3(aR.xy * 40.0, t * 2.0)) - 0.5) * 0.012 * uMotB.z;
    mv.y += (sin(t * 0.6 + aR.y * TAU) * 0.5 + 0.5) * 0.02 * uMotA.w;
    mv.x += sin(t * 0.25 + aR.z * 6.0) * 0.02 * uMotB.y;
    mv.z += (vnoise(vec3(q.xy, t * 0.3)) - 0.5) * 0.06 * uMotC.x;
    p += mv * uMotA.x;
    p.xy = (p.xy - uXf.xy) * (1.0 + sin(uTime * uMotA.y * 0.8) * 0.012 * uMotC.y * uMotA.x) + uXf.xy;
  }

  p = deformStack(p, aR.xyz, uTime);

  vec4 vp = uView * vec4(p, 1.0);
  gl_Position = uViewProj * vec4(p, 1.0);
  float viewDist = -vp.z;

  // Size in pixels. Level-of-detail changes uSpacing so thinning never opens holes.
  float sW = uSpacing * sizeIn * uAppA.x * (1.0 + (aR.y - 0.5) * 2.0 * uAppA.y) * sizeMul;
  float px = sW * uCam.y / (uCam.x > 0.5 ? 1.0 : max(gl_Position.w, 0.01));
  float minPx = uAppA.z * uCam.w, maxPx = uAppA.w * uCam.w;
  float eff = clamp(px, minPx, maxPx);
  float energy = px < minPx ? clamp(px / max(minPx, 1e-3), 0.0, 1.0) : 1.0;
  alphaMul *= max(0.12, energy * energy);

  // Motion blur: stretch along the on-screen velocity.
  float stretch = 0.0, angle = uAppE.z + uAppE.w * uTime * (0.4 + aR.z) + (aR.x - 0.5) * uAppE.w * 0.0;
  if (uAppD.w > 0.001) {
    vec4 c2 = uViewProj * vec4(p + vel * 0.02, 1.0);
    vec2 sv = (c2.xy / c2.w - gl_Position.xy / gl_Position.w) * 0.5 * uViewport;
    float spd = length(sv);
    stretch = uAppD.w * clamp(spd * 0.35, 0.0, 6.0);
    if (stretch > 0.02) angle = atan(-sv.y, sv.x);
  }
  float sprite = eff * (1.0 + stretch);
  float glowR = uAppD.y > 0.001 ? uAppD.z : 1.0;
  gl_PointSize = clamp(sprite * glowR, 1.0, 256.0);

  // Colour (shared with the emitter)
  vec3 c = styleColor(col.rgb, aR.xyz, aN.z, depthRaw, p, uTime);

  // Lighting from the depth gradient (a relief normal), so a flat photo still catches light when it has depth.
  if (uLightA.x > 0.001) {
    float sgn = uMorph.w > 0.5 ? -1.0 : 1.0;
    vec3 n = normalize(vec3(-grad * uMorph.z * sgn, 1.0));
    vec3 Lv = uLightB.xyz;
    float diff = max(dot(n, Lv), 0.0);
    vec3 V = normalize(-uViewDir);
    vec3 Hh = normalize(Lv + V);
    float spec = pow(max(dot(n, Hh), 0.0), 36.0) * uLightA.w;
    float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * uLightB.w;
    vec3 lit = c * (uLightA.y + uLightA.z * diff) * uLightColor + (spec + rim) * uLightColor;
    c = mix(c, lit, clamp(uLightA.x, 0.0, 1.0));
  }

  // Depth fog
  if (uFog.x > 0.001) {
    float ft = smoothstep(uFog.y, uFog.z, viewDist - uCam.z + 1.0);
    c = mix(c, uFogColor, clamp(ft * uFog.x, 0.0, 1.0));
  }

  float a = col.a * uAppB.x * alphaMul * mix(1.0, e, uFade);
  vColor = vec4(max(c, vec3(0.0)), a);
  vS0 = vec4(uAppE.x, uAppE.y, angle, uAppF.x);
  vS1 = vec4(uAppF.y, uAppD.y, glowR, stretch);
  vSeed = aR.x;
}
`;

export const PARTICLE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec4 vColor; in vec4 vS0; in vec4 vS1; in float vSeed;
uniform sampler2D uShapeTex;
out vec4 fragColor;
const float PI = 3.14159265359;

float cover(float d, float soft) {
  float s = clamp(soft, 0.02, 1.0);
  return 1.0 - smoothstep(1.0 - s, 1.0, d);
}

float shapeAlpha(int shape, vec2 c, float soft, float sharp) {
  float r2 = dot(c, c);
  if (shape == 0) return cover(sqrt(r2), soft);
  if (shape == 1) return exp(-r2 * (1.6 + 7.0 * sharp)) * (1.0 - smoothstep(0.82, 1.0, sqrt(r2)));
  if (shape == 2) return cover(sqrt(r2), 0.12);
  if (shape == 3) return cover(max(abs(c.x), abs(c.y)), soft * 0.5);
  if (shape == 4) return cover(max(abs(c.x), abs(c.y) * 2.0), soft * 0.5);
  if (shape == 5) return cover(abs(c.x) + abs(c.y), soft * 0.6);
  if (shape == 6) {
    float ax = abs(c.x), ay = abs(c.y);
    return cover(min(max(ax * 3.2, ay), max(ay * 3.2, ax)), soft * 0.5);
  }
  if (shape == 7) {
    float th = atan(c.y, c.x);
    float rad = mix(0.38, 1.0, pow(0.5 + 0.5 * cos(5.0 * th), 1.6));
    return cover(sqrt(r2) / rad, soft * 0.6);
  }
  if (shape == 8) return texture(uShapeTex, c * 0.5 + 0.5).a;
  float th = atan(c.y, c.x);
  float rad = 0.58 + 0.42 * (0.5 + 0.5 * sin(3.0 * th + vSeed * 40.0)) * (0.55 + 0.45 * sin(5.0 * th + vSeed * 17.0));
  return cover(sqrt(r2) / rad, soft);
}

void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float glow = vS1.y, glowR = vS1.z, stretch = vS1.w;
  float ca = cos(vS0.z), sa = sin(vS0.z);
  c = vec2(ca * c.x + sa * c.y, -sa * c.x + ca * c.y);
  c.y *= 1.0 + stretch;
  float asp = max(vS0.y, 0.05);
  c.x *= max(1.0, 1.0 / asp);
  c.y *= max(1.0, asp);
  vec2 cc = c * glowR;
  float core = shapeAlpha(int(vS0.x + 0.5), cc, vS0.w, vS1.x);
  float a = core;
  if (glow > 0.001) {
    float halo = glow * min(1.0, 3.0 / (glowR * glowR)) * exp(-dot(c, c) * 5.5) * (1.0 - smoothstep(0.85, 1.0, length(c)));
    a = clamp(core + halo * 0.7, 0.0, 1.0);
  }
  a *= vColor.a;
  if (a < 0.002) discard;
  fragColor = vec4(vColor.rgb * a * (1.0 + glow * 0.35), a);
}
`;

/* ───────────────────────────── emitter (stateless, closed form) ───────────────────────────── */

/**
 * Emitted particles. Nothing is simulated: every launch point of the pool is born, flies and fades in a loop, and its
 * position, size and opacity are closed-form functions of (point, time). That makes the stream infinite and loop-free,
 * exactly scrubbable, identical in exports, and free of any per-frame CPU or buffer work.
 *
 *   uEm[0] = (style, life, lifeVariation, period)        uEm[6]  = (turbulence, turbulenceScale, jitter, streak)
 *   uEm[1] = (wave, delay, ramp, prewarm)                uEm[7]  = (size, sizeStart, sizeEnd, sizeVariation)
 *   uEm[2] = (intensity × formation gate, -, directionMode, reverse)   uEm[8] = (opacity, fadeIn, fadeOut, twinkle)
 *   uEm[3] = (direction.xyz, spread)                     uEm[9]  = (tint.rgb, tintAmount)
 *   uEm[4] = (reach, speedVariation, drag, gravity)      uEm[10] = (seed, is3d, 1, 0)
 *   uEm[5] = (wind.xyz, swirl)
 */
export const EMIT_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec4 aPos; in vec4 aR; in vec4 aN; in vec4 aCol; in vec4 aE;

uniform mat4 uViewProj;
uniform vec4 uCam;
uniform vec2 uViewport;
uniform float uTime, uSpacing;
uniform vec4 uAppA, uAppE;
uniform vec4 uEm[11];
${GLSL_COMMON}
${GLSL_HOME}
${GLSL_DEFORM}
${GLSL_STYLE}

out vec4 vColor;
out vec4 vS0;
out vec4 vS1;
out float vSeed;

float h13(float a, float b, float c) { return hash13(vec3(a, b, c)); }

void cull() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  gl_PointSize = 0.0;
  vColor = vec4(0.0); vS0 = vec4(0.0); vS1 = vec4(0.0); vSeed = 0.0;
}

void main() {
  vec4 E0 = uEm[0], E1 = uEm[1], E2 = uEm[2], E3 = uEm[3], E4 = uEm[4], E5 = uEm[5];
  vec4 E6 = uEm[6], E7 = uEm[7], E8 = uEm[8], E9 = uEm[9], E10 = uEm[10];
  float id = float(gl_VertexID);
  float seed = E10.x;
  bool m3 = E10.y > 0.5;
  int style = int(E0.x + 0.5);
  bool prewarm = E1.w > 0.5;
  bool reverse = E2.w > 0.5;

  // Intensity is a live, smooth threshold against a per-point random number: lowering it thins the stream without popping.
  float ig = smoothstep(aR.z * 0.85, aR.z * 0.85 + 0.15, E2.x);
  if (ig < 0.002) { cull(); return; }

  vec3 H = homeOf(aPos, aR);

  // Timing: every point repeats with period 'cyc'; its phase decides when in the cycle it is born.
  float lv = clamp(E0.z, 0.0, 1.0);
  float Li = max(0.05, E0.y * (1.0 - 0.6 * lv + 1.2 * lv * aR.y));
  float period = max(E0.w, 0.05);
  float cyc = style == 0 ? Li : max(period, Li);
  float tt = uTime - (prewarm ? 0.0 : E1.y);
  float aspect = max(uDispC.x, 0.05);
  float ph;
  if (style == 0) {
    ph = aR.x * cyc;
  } else if (style == 1) {
    ph = aR.x * 0.1 * period;
  } else if (style == 2) {
    vec2 d2 = E3.xy;
    float dl = length(d2);
    d2 = dl > 1e-4 ? d2 / dl : vec2(1.0, 0.0);
    float L = max(0.2, abs(aspect * d2.x) + abs(d2.y)) * uXf.w;
    float f = clamp(dot(H.xy - uXf.xy, d2) / L * 0.5 + 0.5, 0.0, 1.0);
    ph = (f * E1.x + aR.x * 0.05) * period;
  } else if (style == 4) {
    vec2 d2 = E3.xy;
    float dl = length(d2);
    d2 = dl > 1e-4 ? d2 / dl : vec2(1.0, 0.0);
    float L = max(0.2, abs(aspect * d2.x) + abs(d2.y)) * uXf.w;
    float f = clamp(dot(H.xy - uXf.xy, d2) / L * 0.5 + 0.5, 0.0, 1.0);
    ph = ((1.0 - f) * E1.x + aR.x * 0.05) * period;
  } else {
    float R = length(vec2(aspect, 1.0)) * uXf.w;
    float f = clamp(length(H.xy - uXf.xy) / R, 0.0, 1.0);
    ph = (f * E1.x + aR.x * 0.03) * period;
  }
  float x = (tt - ph) / cyc;
  float k = floor(x);
  float age = (x - k) * cyc;
  float a = age / Li;
  if (age >= Li || (!prewarm && k < 0.0)) { cull(); return; }

  // Growth: whether this particular birth happens is decided at birth time, so a particle never pops in or out mid-flight.
  float birth = ph + k * cyc;
  float admit = (prewarm || E1.z <= 1e-3) ? 1.0 : smoothstep(0.0, 1.0, birth / E1.z);
  float gate = h13(id, k, seed + 29.3);
  if (gate >= admit) { cull(); return; }

  vec4 cr = vec4(h13(id, k, seed + 1.3), h13(id, k, seed + 7.9), h13(id, k, seed + 13.1), h13(id, k, seed + 19.7));
  vec3 jr = vec3(h13(id, k, seed + 37.1), h13(id, k, seed + 41.3), h13(id, k, seed + 43.7));

  // Direction: a fixed angle, away from the image centre, or along the silhouette normal; then a cone around it.
  int dm = int(E2.z + 0.5);
  vec3 radial = vec3(H.xy - uXf.xy, m3 ? (H.z - uXf.z) * 0.6 : 0.0);
  float rl = length(radial);
  radial = rl > 1e-4 ? radial / rl : vec3(1.0, 0.0, 0.0);
  vec3 base = E3.xyz;
  if (dm == 1) {
    base = radial;
  } else if (dm == 2) {
    vec3 nv = vec3(aE.xy, 0.0);
    float nl = length(nv);
    base = nl > 1e-4 ? nv / nl : radial;
  }
  float cone = E3.w;
  vec3 dir;
  if (m3) {
    vec3 u0 = abs(base.z) < 0.9 ? normalize(cross(base, vec3(0.0, 0.0, 1.0))) : normalize(cross(base, vec3(0.0, 1.0, 0.0)));
    vec3 v0 = cross(base, u0);
    float cs = 1.0 - cr.x * (1.0 - cos(min(cone, PI)));
    float sn = sqrt(max(0.0, 1.0 - cs * cs));
    float phi = cr.y * TAU;
    dir = base * cs + (u0 * cos(phi) + v0 * sin(phi)) * sn;
  } else {
    float da = (cr.x * 2.0 - 1.0) * cone;
    vec2 d2 = rot2(base.xy, da);
    float dl = length(d2);
    dir = vec3(dl > 1e-4 ? d2 / dl : vec2(1.0, 0.0), 0.0);
  }

  // Path. 'aa' runs 0→1 along the flight, or 1→0 when the stream flows into the image.
  float aa = reverse ? 1.0 - a : a;
  float dr = E4.z;
  float fly = abs(dr) < 0.02 ? aa : (1.0 - exp(-dr * aa)) / (1.0 - exp(-dr));
  float sv = max(0.15, 1.0 + (cr.z * 2.0 - 1.0) * E4.y);
  vec3 disp = dir * (E4.x * sv * fly);
  float tA = aa * Li;
  disp += E5.xyz * tA;
  disp.y -= 0.5 * E4.w * tA * tA;
  if (E6.x > 0.001) {
    vec3 pw = H + disp;
    vec3 q = vec3(pw.xy * E6.y, uTime * 0.25 + (m3 ? pw.z * E6.y : 0.0));
    vec3 tv = (vnoise3(q + vec3(5.2, 1.3, 9.1)) - 0.5) * 2.0;
    if (!m3) tv.z = 0.0;
    disp += tv * (E6.x * E4.x * 0.35 * aa);
  }
  vec3 jit = (jr - 0.5) * 2.0 * E6.z;
  if (!m3) jit.z = 0.0;
  vec3 p = H + jit + disp;
  if (abs(E5.w) > 1e-4) {
    vec2 rel = p.xy - uXf.xy;
    p.xy = uXf.xy + rot2(rel, E5.w * aa);
  }
  p = deformStack(p, aR.xyz, uTime);

  gl_Position = uViewProj * vec4(p, 1.0);

  // Size (pixels): relative to the image particles. uSpacing already grows when the level of detail thins the layer, and the pool thins with it.
  float sizeLife = mix(E7.y, E7.z, smoothstep(0.0, 1.0, a));
  float sW = uSpacing * aPos.w * uAppA.x * E7.x * sizeLife * max(0.05, 1.0 + (cr.w * 2.0 - 1.0) * E7.w);
  float px = sW * uCam.y / (uCam.x > 0.5 ? 1.0 : max(gl_Position.w, 0.01));
  float minPx = uAppA.z * uCam.w, maxPx = uAppA.w * uCam.w;
  float eff = clamp(px, minPx, maxPx);
  float energy = px < minPx ? clamp(px / max(minPx, 1e-3), 0.0, 1.0) : 1.0;

  // Opacity over life: fade in, fade out (so every particle vanishes), twinkle.
  float fi = max(E8.y, 1e-3), fo = max(E8.z, 1e-3);
  float env = smoothstep(0.0, fi, a) * (1.0 - smoothstep(1.0 - fo, 1.0, a));
  float tw = 1.0 - E8.w * (0.5 + 0.5 * sin(uTime * (3.0 + 6.0 * cr.w) + aR.x * 40.0));
  float alpha = aCol.a * uAppB.x * E8.x * env * ig * tw * max(0.12, energy * energy);
  if (alpha < 0.002) { cull(); return; }

  float stretch = 0.0;
  float angle = uAppE.z + uAppE.w * uTime * (0.4 + aR.z);
  if (E6.w > 0.001) {
    vec3 vd = dir * (reverse ? -1.0 : 1.0) + E5.xyz * 0.3;
    vec4 c2 = uViewProj * vec4(p + vd * 0.04, 1.0);
    vec2 sv2 = (c2.xy / c2.w - gl_Position.xy / gl_Position.w) * 0.5 * uViewport;
    float spd = length(sv2);
    if (spd > 1e-3) {
      angle = atan(-sv2.y, sv2.x);
      stretch = E6.w * 3.5 * clamp(spd * 0.15, 0.0, 1.0);
    }
  }
  float sprite = eff * (1.0 + stretch);
  float glowR = uAppD.y > 0.001 ? uAppD.z : 1.0;
  gl_PointSize = clamp(sprite * glowR, 1.0, 256.0);

  vec3 c = styleColor(aCol.rgb, aR.xyz, aN.z, aPos.z, p, uTime);
  c = mix(c, E9.rgb, clamp(E9.w * smoothstep(0.0, 1.0, a), 0.0, 1.0));
  vColor = vec4(max(c, vec3(0.0)), alpha);
  vS0 = vec4(uAppE.x, uAppE.y, angle, uAppF.x);
  vS1 = vec4(uAppF.y, uAppD.y, glowR, stretch);
  vSeed = aR.x;
}
`;

/* ───────────────────────────── ambient / background / stream particles ───────────────────────────── */

export const FIELD_VS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform mat4 uViewProj;
uniform vec4 uCam;
uniform vec2 uViewport;
uniform float uTime;
uniform int uKind;
uniform vec4 uF0;   // spread x, spread y, depth range, drift
uniform vec4 uF1;   // size, opacity, speed, angle
uniform vec4 uF2;   // stream length, seed, 0, 0
uniform vec3 uFColor;
${GLSL_COMMON}
out vec4 vC;
out vec2 vDir;
out float vLen;

void main() {
  float id = float(gl_VertexID);
  vec3 h = vec3(hash13(vec3(id, 1.7, uF2.y)), hash13(vec3(id, 5.3, uF2.y)), hash13(vec3(id, 9.1, uF2.y)));
  vec3 p;
  float size = 1.0, alpha = uF1.y;
  vDir = vec2(1.0, 0.0);
  vLen = 1.0;
  float t = uTime;
  if (uKind == 0) {
    p = vec3((h.x * 2.0 - 1.0) * uF0.x, (h.y * 2.0 - 1.0) * uF0.y, (h.z * 2.0 - 1.0) * uF0.z);
    p += curlNoise(p * 0.9 + vec3(0.0, 0.0, t * 0.05)) * 0.12 * uF0.w;
    p.y += sin(t * 0.2 * uF0.w + h.x * 20.0) * 0.03 * uF0.w;
    size = 0.0035 * uF1.x * (0.4 + 1.2 * h.z * h.z);
    alpha *= (0.55 + 0.45 * sin(t * (0.8 + h.x * 2.0) + h.y * 40.0)) * (0.35 + 0.65 * h.y);
  } else if (uKind == 1) {
    p = vec3((h.x * 2.0 - 1.0) * uF0.x * 2.2, (h.y * 2.0 - 1.0) * uF0.y * 2.2, -1.2 - h.z * uF0.z * 2.0);
    p.xy += curlNoise(p * 0.4 + vec3(0.0, 0.0, t * 0.03)).xy * 0.2 * uF0.w;
    size = 0.02 + 0.05 * h.z * h.z;
    alpha *= 0.35 * (0.4 + 0.6 * h.y);
  } else {
    vec2 dir = vec2(cos(uF1.w), sin(uF1.w));
    vec2 perp = vec2(-dir.y, dir.x);
    float s = fract(h.x + t * uF1.z * (0.12 + h.y * 0.5) * 0.4);
    float span = max(uF0.x, uF0.y) * 2.2;
    p = vec3(dir * (s * 2.0 - 1.0) * span + perp * (h.z * 2.0 - 1.0) * span * 0.55, (h.y - 0.5) * uF0.z);
    p.xy += perp * sin(s * 9.0 + h.y * 30.0 + t * 0.7) * 0.03;
    size = 0.003 * uF1.x * (0.5 + h.y);
    alpha *= sin(s * 3.14159) * (0.4 + 0.6 * h.z);
    vDir = dir;
    vLen = 1.0 + uF2.x * 5.0;
  }
  gl_Position = uViewProj * vec4(p, 1.0);
  float px = size * uCam.y / (uCam.x > 0.5 ? 1.0 : max(gl_Position.w, 0.01));
  px = clamp(px, 1.0 * uCam.w, 90.0 * uCam.w);
  if (uKind == 2) px = clamp(px * vLen, 1.0, 120.0 * uCam.w);
  gl_PointSize = px;
  vec4 c2 = uViewProj * vec4(p + vec3(vDir, 0.0) * 0.1, 1.0);
  vec2 sd = (c2.xy / c2.w - gl_Position.xy / gl_Position.w) * uViewport;
  vDir = normalize(sd + vec2(1e-5));
  vC = vec4(uFColor, alpha * (uKind == 0 && px < 1.2 * uCam.w ? 0.6 : 1.0));
}
`;

export const FIELD_FS = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec4 vC; in vec2 vDir; in float vLen;
uniform int uKind;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  if (uKind == 2) {
    vec2 d = vec2(vDir.x, -vDir.y);
    vec2 q = vec2(dot(c, d), dot(c, vec2(-d.y, d.x)));
    q.y *= vLen;
    c = q;
  }
  float r2 = dot(c, c);
  float a = uKind == 1 ? (1.0 - smoothstep(0.55, 1.0, sqrt(r2))) * 0.8 : exp(-r2 * 3.2) * (1.0 - smoothstep(0.8, 1.0, sqrt(r2)));
  a *= vC.a;
  if (a < 0.002) discard;
  fragColor = vec4(vC.rgb * a, a);
}
`;

/* ───────────────────────────── post-processing ───────────────────────────── */

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const COPY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 fragColor;
void main() { fragColor = texture(uTex, vUv); }
`;

/** out = scene over (previous * fade): the trail accumulation. */
export const TRAIL_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene, uPrev;
uniform float uFade;
out vec4 fragColor;
void main() {
  vec4 s = texture(uScene, vUv);
  vec4 p = texture(uPrev, vUv) * uFade;
  p = max(p - vec4(1.0 / 255.0), vec4(0.0));
  fragColor = s + p * (1.0 - s.a);
}
`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform float uThreshold;
out vec4 fragColor;
void main() {
  vec4 c = texture(uTex, vUv);
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThreshold, uThreshold + 0.25, l);
  fragColor = c * k;
}
`;

export const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uDir;   // texel step * radius
out vec4 fragColor;
void main() {
  vec4 s = texture(uTex, vUv) * 0.2270270270;
  s += (texture(uTex, vUv + uDir * 1.3846153846) + texture(uTex, vUv - uDir * 1.3846153846)) * 0.3162162162;
  s += (texture(uTex, vUv + uDir * 3.2307692308) + texture(uTex, vUv - uDir * 3.2307692308)) * 0.0702702703;
  fragColor = s;
}
`;

export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene, uBloom, uBloomWide, uSoft, uSoftWide;
uniform vec4 uBg;        // rgb, alpha (0 = transparent)
uniform vec4 uBg2;       // rgb, gradient on/off
uniform vec4 uFx0;       // bloom, blur, haze, vignette
uniform vec4 uFx1;       // grain, scattering, time, aspect
uniform vec3 uHazeColor;
uniform vec3 uRayColor;
uniform vec2 uLightUv;
out vec4 fragColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 scene = texture(uScene, vUv);
  vec4 soft = texture(uSoft, vUv);
  vec4 wide = texture(uSoftWide, vUv);
  if (uFx0.y > 0.001) scene = mix(scene, soft, clamp(uFx0.y, 0.0, 1.0));
  vec3 bg = uBg.rgb;
  if (uBg2.w > 0.5) {
    float d = length((vUv - 0.5) * vec2(uFx1.w, 1.0)) * 1.15;
    bg = mix(uBg.rgb, uBg2.rgb, smoothstep(0.0, 1.0, d));
  }
  vec3 rgb = scene.rgb + bg * uBg.a * (1.0 - scene.a);
  float a = scene.a + uBg.a * (1.0 - scene.a);
  float glowMass = clamp(soft.a * 0.6 + wide.a * 0.6, 0.0, 1.0);
  if (uFx0.z > 0.001) {
    vec3 veil = uHazeColor * uFx0.z * (glowMass * 0.9 + 0.12);
    rgb += veil * (uBg.a > 0.5 ? 1.0 : glowMass);
    a = max(a, glowMass * uFx0.z * 0.8);
  }
  if (uFx1.y > 0.001) {
    vec2 dir = (uLightUv - vUv) / 14.0;
    vec2 uv = vUv;
    vec3 acc = vec3(0.0);
    float wgt = 1.0;
    for (int i = 0; i < 14; i++) {
      uv += dir;
      acc += texture(uSoft, uv).rgb * wgt;
      wgt *= 0.94;
    }
    vec3 rays = acc / 14.0 * uRayColor * uFx1.y * 2.2;
    rgb += rays;
    a = max(a, max(rays.r, max(rays.g, rays.b)));
  }
  if (uFx0.x > 0.001) {
    vec3 b = texture(uBloom, vUv).rgb + texture(uBloomWide, vUv).rgb * 1.2;
    rgb += b * uFx0.x;
    a = max(a, clamp(max(b.r, max(b.g, b.b)) * uFx0.x, 0.0, 1.0));
  }
  if (uFx0.w > 0.001) {
    float v = 1.0 - uFx0.w * smoothstep(0.35, 1.05, length((vUv - 0.5) * vec2(uFx1.w, 1.0) * 1.35));
    rgb *= v;
    if (uBg.a < 0.5) a *= mix(1.0, v, 0.6);
  }
  if (uFx1.x > 0.001) {
    float g = hash12(gl_FragCoord.xy + uFx1.z * 61.0) - 0.5;
    rgb += g * uFx1.x * 0.22 * max(a, 0.15);
  }
  a = clamp(a, 0.0, 1.0);
  fragColor = vec4(clamp(rgb, 0.0, 1.0), a);
}
`;

