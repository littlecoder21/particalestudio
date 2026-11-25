/**
 * Particle shaders with the Appearance engine.
 *
 * These replace the inline VERT / FRAG strings that used to live in renderer.ts (the originals are kept there as
 * VERT_CLASSIC / FRAG_CLASSIC). The studio renderer, the Three.js export engine and the classic export runtime all
 * import VERT / FRAG from "./renderer", so one change here reaches every output.
 *
 * With `uAp[0].x == 0` (Appearance off) every added line is skipped or multiplies by exactly 1.0, so the picture is
 * identical to the previous shader. Slot meanings are documented in ./uniforms.ts.
 */
import { AP_SLOTS } from "./uniforms";

export const APPEARANCE_VERT = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aVel; layout(location=2) in vec3 aNrm; layout(location=3) in vec4 aMisc;
uniform mat4 uView, uProj; uniform float uPx, uOrtho, uSize, uSizeVar, uSizeAtt, uTime, uOpacity, uEmission, uNorm, uEdge, uDepthFade, uDepthColor, uVelColor, uStretch, uLight, uSpin, uFocus, uRange;
uniform vec3 uLightDir; uniform vec4 uLayer[4]; uniform sampler2D uPalette;
uniform int uBeamCount;
uniform vec4 uBeamOriginLen[20], uBeamDirWidth[20], uBeamProfile[20], uBeamAnim[20], uBeamTint[20], uBeamSideA[20], uBeamSideB[20];
uniform vec4 uAp[${AP_SLOTS}];
out vec4 vCol; out vec2 vDir; out float vStretch;
out vec4 vA; out vec4 vB; out vec4 vC; out vec4 vG;
float h11(float p){ return fract(sin(p*127.1)*43758.5453); }
float h31(vec3 p){ return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453); }
float vnoise(vec3 p){
  vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1.0,0.0,0.0)),f.x), mix(h31(i+vec3(0.0,1.0,0.0)),h31(i+vec3(1.0,1.0,0.0)),f.x), f.y),
             mix(mix(h31(i+vec3(0.0,0.0,1.0)),h31(i+vec3(1.0,0.0,1.0)),f.x), mix(h31(i+vec3(0.0,1.0,1.0)),h31(i+vec3(1.0,1.0,1.0)),f.x), f.y), f.z);
}
float distro(float mode, float h, float h2, float h3, vec3 Pn){
  if(mode < 0.5) return mix(0.5, h, 0.25);
  if(mode < 1.5) return pow(h, 1.6);
  if(mode < 2.5) return (h+h2+h3)/3.0;
  if(mode < 3.5) return mix(h, vnoise(Pn*3.0), 0.7);
  if(mode < 4.5) return pow(h, 3.2);
  if(mode < 5.5) return 1.0-pow(1.0-h, 2.2);
  if(mode < 6.5) return h;
  return clamp(floor(h*3.0)/2.0 + (h2-0.5)*0.12, 0.0, 1.0);
}
float interiorPat(float mode, vec3 Pn, float scale, float ang, float warp){
  vec3 w = Pn + warp*0.35*(vec3(vnoise(Pn*2.3+1.7), vnoise(Pn*2.3+8.1), vnoise(Pn*2.3+4.4))-0.5);
  float f = mix(2.0, 18.0, scale);
  float cs = cos(ang), sn = sin(ang);
  vec3 rw = vec3(cs*w.x - sn*w.z, w.y, sn*w.x + cs*w.z);
  if(mode < 1.5){ return pow(0.5+0.5*cos(length(w)*f), 2.0); }
  if(mode < 2.5){ return pow(0.5+0.5*cos(atan(w.z, w.x)*floor(f*0.7+3.0)), 2.0); }
  if(mode < 3.5){ vec3 g = abs(fract(rw*f*0.35)-0.5); return smoothstep(0.36, 0.5, max(g.x, max(g.y, g.z))); }
  if(mode < 4.5){
    vec3 p = rw*f*0.5;
    float hx = cos(dot(p, vec3(2.0,1.0,0.0))) + cos(dot(p, vec3(-1.0,1.7,0.6))) + cos(dot(p, vec3(-1.0,-0.7,1.7)));
    return smoothstep(0.9, 2.7, hx);
  }
  float n = vnoise(w*f*0.25);
  return pow(1.0-abs(2.0*n-1.0), 6.0);
}
vec3 rampColor(float u, int cnt){
  float x = clamp(u, 0.0, 1.0)*float(cnt-1);
  int i0 = min(int(floor(x)), cnt-2); float f = x - float(i0);
  return mix(uAp[28+i0].rgb, uAp[29+i0].rgb, f);
}
vec3 flowField(vec3 Pn, vec3 nW, float hasNn, float tf){
  vec3 up = vec3(0.0,1.0,0.0);
  vec3 tang = hasNn > 0.5 ? cross(nW, up) : cross(Pn, up);
  float tl = length(tang); tang = tl > 1e-3 ? tang/tl : vec3(1.0,0.0,0.0);
  float rl = length(Pn); vec3 outw = rl > 1e-3 ? Pn/rl : vec3(0.0,1.0,0.0);
  vec3 sw = cross(up, Pn); float sl = length(sw); sw = sl > 1e-3 ? sw/sl : tang;
  vec3 rd = vec3(Pn.x, 0.0, Pn.z); float dl = length(rd); rd = dl > 1e-3 ? rd/dl : outw;
  vec3 qn = Pn*mix(4.5, 1.1, uAp[22].x);
  vec3 n1 = vec3(vnoise(qn+vec3(0.0,0.0,tf)), vnoise(qn+vec3(5.2,1.3,tf)), vnoise(qn+vec3(2.7,8.1,tf)))*2.0-1.0;
  vec3 n2 = vec3(vnoise(qn*2.3+vec3(1.7,9.2,-tf)), vnoise(qn*2.3+vec3(8.3,2.8,-tf)), vnoise(qn*2.3+vec3(4.1,6.7,-tf)))*2.0-1.0;
  vec3 dirc = vec3(cos(uAp[21].w), sin(uAp[21].w), 0.0);
  return uAp[20].y*tang + uAp[20].z*outw + uAp[20].w*(n1 + n2*uAp[22].z*0.6) + uAp[21].x*sw + uAp[21].y*rd + uAp[21].z*dirc;
}
void main(){
  float ap = uAp[0].x;
  float layer = floor(aMisc.w); float ph = fract(aMisc.w); int li = int(clamp(layer,0.,3.));
  float sd = uAp[0].y;
  vec3 P = aPos;
  if(ap > 0.5 && uAp[8].w > 0.0){
    float dA = uAp[8].w*0.03*uRange*(0.25 + h11(ph*71.3 + sd*0.31));
    P += dA*vec3(sin(uTime*0.37+ph*37.1), sin(uTime*0.29+ph*91.7+1.3), sin(uTime*0.43+ph*53.3+2.1));
  }
  vec4 vp = uView*vec4(P,1.0); float depth = -vp.z; gl_Position = uProj*vp;
  float speed = length(aVel); vec2 vv = (uView*vec4(aVel,0.0)).xy; float vl = length(vv);
  float hasN = step(0.01, dot(aNrm,aNrm)); vec3 nv = (uView*vec4(aNrm,0.0)).xyz; nv = hasN > 0.5 ? normalize(nv) : vec3(0.0,0.0,1.0);
  float facing = abs(nv.z); float rim = mix(0.5, 1.0-facing*facing, hasN);
  float b = 1.0 + uEdge*(rim*rim*1.3 - 0.35);
  float lam = mix(0.6, max(0.0, dot(nv, uLightDir)), hasN); b *= mix(1.0, 0.3 + 1.0*lam, uLight);
  float dz = clamp((depth-(uFocus-uRange))/(2.0*uRange),0.0,1.0);
  float fade = mix(1.0, 0.26+0.74*(1.0-dz), uDepthFade);
  float t = clamp(aMisc.x + uDepthColor*(dz-0.5) + uVelColor*clamp(speed*0.25,0.0,1.0), 0.0, 1.0);
  vec3 col = texture(uPalette, vec2(t, (layer+0.5)/4.0)).rgb;

  float szMul = 1.0, aMul = 1.0, bMul = 1.0, coreMul = 1.0, hSz = h11(ph*91.7), sizeVar = uSizeVar, microK = 1.0;
  float haloRm = 1.0, haloAmt = 0.0, outerAmt = 0.0, formId = 0.0, apFlare = 0.0, profEff = 1.0, sharpEff = 0.8;
  float bend = 0.0, taperAsp = 0.0, flip = 0.0, glowSoft = 0.0, falloffId = 0.0, formGlow = 0.0, formSize = 1.0, formLen = 1.0, useForm = 0.0;
  vec2 formDir = vec2(1.0,0.0); vec3 glowRgb = vec3(0.0);
  if(ap > 0.5){
    float r0 = h11(ph*91.7 + sd*0.37), r1 = h11(ph*53.3 + sd*1.71 + 3.0), r2 = h11(ph*29.3 + sd*2.93 + 7.0), r3 = h11(ph*17.9 + sd*0.59 + 11.0);
    float r4 = h11(ph*41.1 + sd*1.13 + 13.0), r5 = h11(ph*67.3 + sd*0.83 + 17.0), r6 = h11(ph*23.7 + sd*2.11 + 19.0), r7 = h11(ph*71.3 + sd*0.31 + 5.0);
    float r8 = h11(ph*83.9 + sd*1.49 + 23.0), r9 = h11(ph*11.3 + sd*0.17 + 29.0), r10 = h11(ph*61.7 + sd*0.77 + 31.0);
    vec3 Pn = P/max(0.001, uRange);
    float rad = length(Pn);
    float luma = dot(col, vec3(0.299,0.587,0.114));
    float stOn = uAp[16].x;
    float ew = stOn > 0.5 ? clamp(uAp[16].w, 0.03, 0.8) : 0.3;
    float eR = smoothstep(1.0-ew*1.25, 1.02, rad);
    float eN = (hasN > 0.5 && (stOn < 0.5 || uAp[16].y > 0.5)) ? pow(clamp(1.0-abs(nv.z), 0.0, 1.0), 1.6) : 0.0;
    float edge = clamp(max(eR, eN*0.85), 0.0, 1.0);

    float cls = r1 < uAp[3].y ? 0.0 : (r1 < uAp[3].z ? 1.0 : (r1 < uAp[3].w ? 2.0 : 3.0));
    float clsSize = cls < 0.5 ? 1.0 : (cls < 1.5 ? 1.45 : (cls < 2.5 ? mix(2.6,4.2,r9) : 0.85));
    float clsAlpha = cls < 0.5 ? 1.0 : (cls < 1.5 ? 0.9 : (cls < 2.5 ? 0.16 : 1.35));
    szMul *= clsSize; aMul *= clsAlpha;
    profEff = uAp[3].x; sharpEff = uAp[2].x;
    if(cls > 1.5 && cls < 2.5){ profEff = 2.0; sharpEff = 0.0; } else if(cls > 2.5){ profEff = 5.0; sharpEff = max(sharpEff, 0.7); }

    // core: size, brightness, opacity
    coreMul = uAp[1].x; sizeVar = uAp[1].y; microK = uAp[2].w;
    hSz = distro(uAp[0].w, r0, r6, r10, Pn);
    bMul *= uAp[1].z*mix(1.0-uAp[2].y, 1.0+uAp[2].y*0.6, distro(uAp[0].w, r2, r7, r8, Pn));
    aMul *= uAp[1].w*mix(1.0-uAp[2].z, 1.0, r3);

    // depth cues
    float dAmt = uAp[7].z;
    float dze = clamp(dz + (0.5-uAp[7].w)*0.5*dAmt + (r7-0.5)*0.4*dAmt, 0.0, 1.0);
    szMul *= 1.0 + dAmt*uAp[8].x*(0.5-dze)*1.1;
    aMul *= 1.0 - dAmt*uAp[8].y*dze*0.85;
    bMul *= 1.0 - dAmt*uAp[8].z*dze*0.7;

    // colour response
    vec3 tint = uAp[12].rgb; float cm = uAp[11].y;
    if(uAp[11].w > 0.0){
      float ang = (r9-0.5)*uAp[11].w*1.6, cs = cos(ang), sn = sin(ang); vec3 ax = vec3(0.57735);
      col = col*cs + cross(ax, col)*sn + ax*dot(ax, col)*(1.0-cs);
    }
    if(cm > 0.5 && cm < 1.5) col = mix(col, tint*(0.35+0.95*luma), 0.9);
    else if(cm > 1.5 && cm < 2.5) col = mix(col, vec3(1.0)*(0.55+0.55*luma), 0.85);
    else if(cm > 2.5) col = mix(col, vec3(0.72,0.9,1.0)*(0.55+0.6*luma), 0.7);
    col *= uAp[11].z;
    col = mix(col, tint*(0.5+luma), uAp[12].w*dze*0.8);
    float spN = clamp(speed*0.25, 0.0, 1.0);
    col = mix(col, col+vec3(0.5), uAp[13].x*spN*0.6); bMul *= 1.0 + uAp[13].x*spN*0.8;

    // formation light
    bMul *= 1.0 + uAp[9].w*pow(edge, 1.4)*1.1;
    aMul *= 1.0 - uAp[10].x*(1.0-edge)*0.85; bMul *= 1.0 - uAp[10].x*(1.0-edge)*0.4;
    if(uAp[10].y > 0.0){
      vec3 sdir = normalize(vec3(cos(uAp[10].z), 0.3, sin(uAp[10].z)));
      float sc = dot(Pn, sdir)*0.5 + 0.5, sp0 = fract(uTime*uAp[10].w*0.12)*1.7 - 0.35;
      float bump = exp(-pow((sc-sp0)/max(0.05, uAp[11].x), 2.0));
      bMul *= 1.0 + uAp[10].y*bump*1.6; szMul *= 1.0 + uAp[10].y*bump*0.18;
    }

    // structure: edge, interior, colour ramp, wave, reveal
    if(stOn > 0.5){
      bMul *= 1.0 + uAp[16].z*edge*1.2;
      col = mix(col, uAp[17].rgb*(0.6+0.8*luma), clamp(uAp[17].w*edge*1.25, 0.0, 1.0));
      szMul *= 1.0 + uAp[18].z*edge*1.1;
      if(uAp[18].x > 0.0){
        float hit = step(1.0-uAp[18].x*0.5, r9)*smoothstep(0.05, 0.8, edge);
        bMul *= 1.0 + hit*1.8; szMul *= 1.0 + hit*mix(0.5,1.6,uAp[18].y); aMul *= 1.0 + hit*0.5;
      }
      aMul *= 1.0 - uAp[18].w*(1.0-edge)*0.8; bMul *= 1.0 - uAp[18].w*(1.0-edge)*0.3;
      if(uAp[19].x > 0.5){
        float pat = interiorPat(uAp[19].x, Pn, uAp[19].y, uAp[19].w, uAp[20].x);
        bMul *= mix(1.0, 0.18+1.55*pat, uAp[19].z); aMul *= mix(1.0, 0.35+0.9*pat, uAp[19].z*0.8);
      }
      float rm = uAp[23].x;
      if(rm > 0.5){
        float u;
        if(rm < 1.5) u = clamp((1.0-max(rad, 0.9*eN))/max(0.2, uAp[24].w), 0.0, 1.0);
        else if(rm < 2.5) u = dot(Pn, vec3(cos(uAp[24].z), sin(uAp[24].z), 0.0))*0.5 + 0.5;
        else if(rm < 3.5) u = rad;
        else if(rm < 4.5) u = atan(Pn.z, Pn.x)/6.2831853 + 0.5;
        else u = vnoise(Pn*3.2 + uTime*0.05);
        u = u*uAp[23].w + uAp[23].z + (r10-0.5)*uAp[24].y*0.6 + uTime*uAp[24].x*0.15;
        u = (uAp[23].w > 1.001 || uAp[24].x > 0.001) ? fract(u) : clamp(u, 0.0, 1.0);
        col = mix(col, rampColor(u, int(uAp[25].x))*(0.55+0.65*luma), uAp[23].y);
      }
      float wm = uAp[25].y;
      if(wm > 0.5 && uAp[25].z > 0.0){
        float cw;
        if(wm < 1.5) cw = dot(Pn, vec3(cos(uAp[27].z), sin(uAp[27].z), 0.0))*0.5 + 0.5;
        else if(wm < 2.5) cw = rad;
        else if(wm < 3.5) cw = 1.0 - max(rad, 0.9*eN);
        else cw = vnoise(Pn*2.2 + uTime*0.07);
        float wv = 0.5 + 0.5*cos(6.2831853*(cw*uAp[26].y - uTime*uAp[25].w*0.5));
        float band = smoothstep(1.0-uAp[26].x*2.0-0.02, 1.0, wv);
        bMul *= 1.0 + uAp[25].z*band*1.2; szMul *= 1.0 + uAp[25].z*band*0.35;
      }
      float rv = uAp[26].z;
      if(rv > 0.5){
        float T = max(0.5, uAp[26].w), H = uAp[27].x, S = max(0.02, uAp[27].y);
        float cyc = mod(uTime, T+H), pr = clamp(cyc/T, 0.0, 1.0), co;
        if(rv < 1.5) co = clamp(dot(Pn, vec3(cos(uAp[27].z), sin(uAp[27].z), 0.0))*0.5 + 0.5, 0.0, 1.0);
        else if(rv < 2.5) co = clamp(rad, 0.0, 1.0);
        else if(rv < 3.5) co = clamp(1.0-rad, 0.0, 1.0);
        else co = r10;
        float vis = smoothstep(co, co+S, pr*(1.0+S)), tail = 1.0 - smoothstep(T+H-0.4, T+H, cyc);
        aMul *= vis*tail; szMul *= mix(0.35, 1.0, vis);
      }
    }

    // accents
    float gA = uAp[9].x;
    float apGlint = step(1.0-gA*0.75-0.02, r8)*pow(max(0.0, sin(uTime*(0.4+1.1*r10) + ph*47.0)), 18.0)*step(0.001, gA);
    apFlare = max(apGlint, cls > 2.5 ? 0.6 : 0.0);
    bMul *= 1.0 + apGlint*1.2;
    float tw = pow(0.5+0.5*sin(uTime*(9.0+9.0*r10) + ph*61.0), 2.0);
    aMul *= 1.0 - uAp[9].y*0.6*tw*(cls > 2.5 ? 1.0 : 0.45);
    float pu = sin(uTime*1.1 + ph*18.85);
    szMul *= 1.0 + uAp[9].z*0.22*pu; aMul *= 1.0 + uAp[9].z*0.3*pu;

    // particle form (core particles only)
    float formKind = uAp[13].y;
    if(formKind > 0.5 && cls < 0.5 && r5 < uAp[13].z){
      useForm = 1.0; formId = formKind; formGlow = uAp[15].y; haloAmt = formGlow*0.7; formLen = uAp[13].w; formSize = uAp[15].z;
      taperAsp = formKind < 2.5 ? uAp[14].y : uAp[14].z;
      flip = cos(uTime*uAp[14].w*2.2 + ph*6.2832);
      bend = (r10-0.5)*2.0*uAp[15].w*1.2;
      float al = uAp[15].x;
      vec2 rnd = vec2(cos(r6*6.2832 + uTime*uAp[14].w*0.3*(r10-0.5)), sin(r6*6.2832 + uTime*uAp[14].w*0.3*(r10-0.5)));
      vec2 fdir = (uView*vec4(flowField(Pn, aNrm, hasN, uTime*uAp[22].y*0.3), 0.0)).xy; float fl = length(fdir);
      vec2 flowD = fl > 1e-4 ? fdir/fl : rnd;
      if(al < 0.5) formDir = flowD;
      else if(al < 1.5){ vec2 rv2 = (uView*vec4(Pn, 0.0)).xy; float rl = length(rv2); formDir = rl > 1e-4 ? vec2(-rv2.y, rv2.x)/rl : rnd; }
      else if(al < 2.5) formDir = vl > 1e-3 ? vv/vl : flowD;
      else formDir = rnd;
    }

    // glow / halo
    if(uAp[4].x > 0.5 && useForm < 0.5){
      float bri = clamp(bMul*0.6, 0.0, 1.0);
      float prob = uAp[5].z*(1.0 + uAp[6].y*spN*2.0);
      float ord = (r4 < prob && bri >= uAp[5].w) ? 1.0 : 0.0;
      float hOn = cls < 0.5 ? ord : (cls < 1.5 ? 1.0 : (cls > 2.5 ? 0.85 : 0.0));
      float R = clamp(uAp[4].z*(1.0 + (r10-0.5)*2.0*uAp[6].x*0.7), 1.0, uAp[0].z);
      haloRm = mix(1.0, R, hOn); haloAmt = hOn*uAp[4].y*1.5/R; outerAmt = hOn*uAp[5].x;
      glowSoft = uAp[4].w; falloffId = uAp[5].y;
      glowRgb = uAp[7].y > 0.5 ? vec3(uAp[6].z, uAp[6].w, uAp[7].x)*uEmission : col*uEmission;
    }
  }

  float sz = uSize * coreMul * mix(1.0-sizeVar, 1.0+sizeVar, hSz) * aMisc.y * uLayer[li].x * szMul;
  float persp = uOrtho > 0.5 ? uPx : (uSizeAtt > 0.5 ? uPx/max(depth,0.01) : uPx/max(uFocus,0.01));
  float px = sz*persp;
  float stretch = 1.0 + uStretch*clamp(speed*0.3, 0.0, 5.0);
  vec2 dir = vl > 1e-3 && uStretch > 0.0 ? vv/vl : vec2(cos(ph*6.2832+uSpin*uTime*(ph-0.5)), sin(ph*6.2832+uSpin*uTime*(ph-0.5)));
  float size = clamp(px*stretch, 1.0, 120.0);
  float energy = min(1.0, (px*px)/1.0);
  vA = vec4(-1.0, 0.0, 0.0, 0.0); vB = vec4(0.0); vC = vec4(0.0); vG = vec4(0.0);
  if(ap > 0.5){
    float pxe = px < 1.0 ? px*microK : px;
    energy = min(1.0, pxe*pxe);
    float dia = max(px*stretch, 1.0), body = dia, spr;
    if(formId > 0.5 && formId < 2.5){ body = dia*formLen*(formId > 1.5 ? 5.6 : 3.4); spr = body*(1.0+formGlow*0.5)*1.04; }
    else if(formId > 2.5){ body = dia*formSize; spr = body*(1.0+formGlow*0.6)*1.18; }
    else spr = body*haloRm;
    spr = clamp(spr*(1.0+apFlare*0.9), 1.0, 128.0);
    size = spr;
    if(useForm > 0.5) dir = formDir;
    float coreF = clamp(body/spr, 0.02, 1.0);
    float thickPx = max(uAp[14].x*(formId > 1.5 && formId < 2.5 ? 0.75 : 1.0), 0.3);
    vA = vec4(coreF, formId, haloAmt, apFlare);
    vB = vec4(profEff, sharpEff, taperAsp, thickPx/spr);
    vC = vec4(formId > 0.5 && formId < 2.5 ? bend : falloffId, glowSoft, flip, uAp[7].y);
    vG = vec4(glowRgb, outerAmt);
  }
  gl_PointSize = size;
  float a = uOpacity*uNorm*aMisc.z*uLayer[li].y*fade*b*energy*aMul;
  col *= bMul;
  float beamEnergy = 0.0; vec3 beamColor = vec3(0.0);
  for(int i=0;i<20;i++){
    if(i>=uBeamCount) break;
    vec4 originLen=uBeamOriginLen[i], dirWidth=uBeamDirWidth[i], profile=uBeamProfile[i], anim=uBeamAnim[i], tint=uBeamTint[i];
    vec3 beamDir=dirWidth.xyz; vec3 rel=aPos-originLen.xyz;
    float alongDistance=dot(rel,beamDir), u=alongDistance/originLen.w;
    if(u<0.0||u>1.0) continue;
    vec3 lateral=rel-beamDir*alongDistance;
    float sa=dot(lateral,uBeamSideA[i].xyz), sb=dot(lateral,uBeamSideB[i].xyz);
    float bendA=0.0, bendB=0.0;
    if(profile.x>1.5&&profile.x<2.5){
      bendA=profile.z*sin(3.14159265*u)+profile.z*0.22*tint.y*sin(u*7.5+anim.y+uTime*anim.x*0.31);
    }else if(profile.x>2.5){
      float turn=u*6.2831853*max(0.25,abs(tint.z))+anim.y+uTime*anim.x*0.31;
      float helixRadius=dirWidth.w*(0.8+profile.y*0.12);
      bendA=cos(turn)*helixRadius; bendB=sin(turn)*helixRadius;
    }
    float widen=profile.x>0.5&&profile.x<1.5?profile.y:profile.y*0.12;
    float swell=1.0+0.38*tint.y*sin(u*4.2+anim.y+uTime*anim.x*0.33);
    float radius=dirWidth.w*(1.0+widen*u)*swell;
    float q=length(vec2(sa-bendA,sb-bendB))/max(0.001,radius);
    if(q>7.4) continue;
    float q2=q*q;
    float beamProfile=0.8*exp(-q2)+0.28*exp(-q2/7.84);
    float alongFade=smoothstep(0.0,anim.z,u)*(1.0-smoothstep(1.0-anim.w,1.0,u));
    float wave=0.84+0.16*sin(u*9.0-uTime*anim.x*0.5+anim.y)+0.07*sin(u*23.0+q*0.6+uTime*anim.x*1.6+anim.y);
    float reflectivity=hasN>0.5?0.3+0.7*max(dot(normalize(aNrm),-beamDir),0.0):0.25+0.75*h11(ph*113.1);
    float glint=pow(max(0.0,sin(uTime*(0.6+anim.x)+ph*6.2832)),8.0);
    float reflected=beamProfile*alongFade*max(0.0,wave)*profile.w*reflectivity*(0.82+0.18*glint);
    beamEnergy+=reflected;
    beamColor+=texture(uPalette,vec2(tint.x,(layer+0.5)/4.0)).rgb*reflected;
  }
  if(beamEnergy>0.0001) col+=beamColor/max(beamEnergy,0.0001)*min(2.5,beamEnergy)*1.25;
  vCol = vec4(col*uEmission, a); vDir = dir; vStretch = stretch;
}`;

export const APPEARANCE_FRAG = `#version 300 es
precision highp float;
in vec4 vCol; in vec2 vDir; in float vStretch; in vec4 vA; in vec4 vB; in vec4 vC; in vec4 vG;
uniform int uShape; uniform float uSoft;
out vec4 o;
float coreProfile(float prof, float sharp, float rc){
  float r2 = rc*rc;
  if(prof < 1.5) return smoothstep(1.0, 1.0-mix(0.55,0.06,sharp), rc);
  if(prof < 2.5) return exp(-r2*mix(2.6,5.0,sharp))*smoothstep(1.6, 1.0, rc);
  if(prof < 3.5) return smoothstep(1.0, mix(0.68,0.9,sharp), rc);
  if(prof < 4.5) return (0.62*exp(-r2*mix(2.4,3.4,sharp)) + 0.55*exp(-r2*mix(10.0,16.0,sharp)))*smoothstep(1.7, 1.0, rc);
  return exp(-r2*mix(5.5,9.0,sharp))*smoothstep(1.5, 1.0, rc);
}
float falloffF(float id, float r, float soft){
  float x = clamp(r, 0.0, 1.0);
  float gau = exp(-x*x*5.5)*smoothstep(1.0, 0.82, x);
  float v = id < 0.5 ? 1.0-x : (id < 1.5 ? (1.0-x)*(1.0-x)*(1.0+2.0*x) : (id < 2.5 ? exp(-x*4.5)*(1.0-x) : gau));
  return mix(v, gau, soft*0.45);
}
void main(){
  vec2 c = gl_PointCoord*2.0-1.0;
  if(vA.x < 0.0){
    vec2 q = vec2(dot(c,vDir), dot(c,vec2(-vDir.y,vDir.x))); q.x /= max(vStretch*0.55,1.0); q.x *= 1.0;
    float r2 = dot(q,q), r = sqrt(r2), a;
    if(uShape==0){ a = exp(-r2*mix(7.0,2.2,uSoft)) * smoothstep(1.0,0.72,r); }
    else if(uShape==1){ a = smoothstep(1.0,0.82,r); }
    else if(uShape==2){ a = smoothstep(0.22,0.0,abs(r-0.72)); }
    else if(uShape==3){ a = max(exp(-abs(q.x)*14.0-abs(q.y)*2.5), exp(-abs(q.y)*14.0-abs(q.x)*2.5)) * smoothstep(1.0,0.8,r) + 0.5*exp(-r2*12.0); }
    else if(uShape==4){ a = 1.0-smoothstep(0.78,0.98,max(abs(q.x),abs(q.y))); }
    else { a = 1.0-smoothstep(0.7,0.95,abs(q.x)+abs(q.y)); }
    if(a < 0.004) discard;
    o = vec4(vCol.rgb*vCol.a*a, vCol.a*a);
    return;
  }
  float coreF = vA.x, form = vA.y, haloAmt = vA.z, flare = vA.w;
  float rr = length(c);
  vec2 q = vec2(dot(c,vDir), dot(c,vec2(-vDir.y,vDir.x)));
  float aCore = 0.0, aHalo = 0.0;
  if(form < 0.5){
    vec2 qs = q; qs.x /= max(vStretch*0.55, 1.0);
    aCore = coreProfile(vB.x, vB.y, length(qs)/coreF);
    float rg = clamp(rr, 0.0, 1.0);
    aHalo = haloAmt*0.55*falloffF(vC.x, rg, vC.y) + vG.w*haloAmt*0.3*exp(-rg*rg*3.2)*smoothstep(1.0, 0.7, rg);
    if(flare > 0.001){
      float fx = max(exp(-abs(c.x)*18.0-abs(c.y)*3.2), exp(-abs(c.y)*18.0-abs(c.x)*3.2))*smoothstep(1.0, 0.75, rr);
      aCore += flare*(fx*0.9 + 0.35*exp(-rr*rr*14.0));
    }
  } else if(form < 2.5){
    float lx = q.x/coreF, yb = q.y - vC.x*lx*lx*coreF*0.35, th = max(vB.w, 0.002);
    float body = exp(-(yb*yb)/(th*th*0.9));
    float tp = pow(clamp(1.0-abs(lx), 0.0, 1.0), vB.z*1.6)*smoothstep(1.0, 0.9, abs(lx));
    aCore = body*tp*(1.0 + 0.4*exp(-pow(lx+0.85, 2.0)*18.0));
    aHalo = haloAmt*0.6*exp(-(yb*yb)/(th*th*14.0))*smoothstep(1.15, 0.0, abs(lx));
    if(flare > 0.001) aCore += flare*0.5*exp(-rr*rr*14.0);
  } else {
    vec2 p = q/coreF; float e = length(p), s;
    if(form < 3.5){ float w = vB.z*mix(0.18, 1.0, abs(vC.z))+0.04; float lens = abs(p.y) - w*(1.0-p.x*p.x); s = smoothstep(0.1, -0.06, lens)*step(abs(p.x), 1.02) + 0.3*exp(-pow((abs(p.y)-w*(1.0-p.x*p.x))*9.0, 2.0))*step(abs(p.x), 1.0); }
    else if(form < 4.5){ s = smoothstep(0.2, 0.0, abs(e-0.78)) + 0.15*exp(-e*e*3.0); }
    else if(form < 5.5){ s = max(smoothstep(0.16, 0.04, abs(p.y))*smoothstep(1.0, 0.85, abs(p.x)), smoothstep(0.16, 0.04, abs(p.x))*smoothstep(1.0, 0.85, abs(p.y))) + 0.35*exp(-e*e*10.0); }
    else if(form < 6.5){ s = (1.0-smoothstep(0.82, 1.0, sqrt(abs(p.x))+sqrt(abs(p.y))))*(0.45+0.55*exp(-e*e*4.0)); }
    else { s = 1.0-smoothstep(0.78, 0.98, abs(p.x)+abs(p.y)); }
    aCore = s;
    aHalo = haloAmt*0.6*exp(-e*e*1.6)*smoothstep(1.0/coreF, 0.0, e*0.9);
    if(flare > 0.001) aCore += flare*0.5*exp(-rr*rr*14.0);
  }
  float aT = aCore + aHalo;
  if(aT < 0.004) discard;
  vec3 hc = vC.w > 0.5 ? vG.rgb : vCol.rgb;
  o = vec4((vCol.rgb*aCore + hc*aHalo)*vCol.a, aT*vCol.a);
}`;
