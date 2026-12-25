/** Lean export: bakes one layer's particles and writes only the shader lines the current settings use.
 *  Always transparent; no interaction, camera or rotation. */
import { decodeAsset } from "../image/ImageLoader";
import { buildEmitterPool } from "../image/EmitterSources";
import { STATIC_STRIDE } from "../core/ParticleBuffer";
import { runChain } from "../workers/samplerCore";
import type { ImageProject } from "../core/types";

const f = (n: number) => (Number(n) || 0).toFixed(4);

export async function buildLeanExport(project: ImageProject, title: string) {
  const layer = project.layers.find((l) => l.visible && l.assets.length);
  const asset = project.assets.find((a) => a.id === layer?.assets[0]);
  if (!layer || !asset) throw new Error("Add a visible image layer first.");
  const res = layer.sampling.resolution;
  const image = await decodeAsset(asset, res, "color");
  const depthImage = asset.depthUrl ? await decodeAsset(asset, res, "depth") : null;
  const b = (await runChain({ images: [{ image, depthImage }], sampling: layer.sampling, depth: layer.depth, mapping: layer.morph.mapping }, true)).buffers[0];
  const e = layer.emitter, d = project.environment.dispersion, t = layer.transform;
  const pool = e.enabled ? buildEmitterPool(b, e, layer.sampling.seed) : null;
  const M = pool?.count ?? 0, N = b.count + M;
  const pos = new Int16Array(N * 5), col = new Uint8Array(N * 4);
  const cos = Math.cos(t.rotation), sin = Math.sin(t.rotation);
  const q = (v: number) => Math.max(-32767, Math.min(32767, Math.round(v * 8000)));
  const put = (i: number, x: number, y: number, s: number, nx: number, ny: number, c: Uint8Array, j: number) => {
    x *= (t.flipX ? -1 : 1) * t.scale; y *= (t.flipY ? -1 : 1) * t.scale;
    pos.set([q(x * cos - y * sin + t.x), q(x * sin + y * cos + t.y), q(s), q(nx), q(ny)], i * 5);
    col.set(c.subarray(j * 4, j * 4 + 4), i * 4);
  };
  for (let i = 0; i < b.count; i++) put(i, b.x[i], b.y[i], b.size[i], 0, 0, b.color, i);
  if (pool) for (let i = 0; i < M; i++) {
    const s = i * STATIC_STRIDE;
    put(b.count + i, pool.stat[s], pool.stat[s + 1], pool.stat[s + 3], pool.extra[i * 4], pool.extra[i * 4 + 1], pool.color, i);
  }
  const b64 = (u: ArrayBufferView) => {
    const a = new Uint8Array(u.buffer); let s = "";
    for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768));
    return btoa(s);
  };
  const size = Math.sqrt((4 * b.aspect) / b.count) * layer.appearance.size * 0.9 * t.scale;

  let disp = "";
  if (d.amount > 0.001) {
    disp = `vec2 D=vec2(${f(Math.cos(d.angle))},${f(Math.sin(d.angle))}),Q=vec2(-D.y,D.x);
float F=dot(p-O,D)/max(.2,abs(${f(b.aspect)}*D.x)+abs(D.y))*.5+.5;
float w=clamp((smoothstep(${f(d.start)},1.,F)-r0*${f(d.spread * 0.55)})/${f(Math.max(1 - d.spread * 0.55, 0.15))},0.,1.);
w=w*w*(3.-2.*w)*${f(d.amount)};\n`;
    disp += d.animate
      ? `float u=fract((t-${f(d.delay)})/(${f(d.cycle)}*(.7+.6*r2))+r1);float m=${d.gather ? "1.-u" : "u"};
float s=m*(.55+.45*m);w*=smoothstep(0.,${f(Math.max(d.ramp, 0.01))},t-${f(d.delay)});
al*=mix(1.,smoothstep(0.,.07,m)*(1.-smoothstep(.6,1.,m)),smoothstep(.02,.2,w))*(1.-${f(d.fade)}*w*s);
p+=(D*(.2+1.15*r1*r1)*1.6+Q*(r2*2.-1.)*${f(d.spread * 0.7)})*${f(d.distance)}*w*s;\n`
      : `p+=(D*(.2+1.15*r1*r1)+Q*(r2*2.-1.)*${f(d.spread * 0.5)})*${f(d.distance)}*w;al*=1.-${f(d.fade)}*w;\n`;
  }

  let emit = "";
  if (pool) {
    const stream = e.style === "stream";
    const dir = e.direction === "radial" ? "normalize(p-O+1e-5)" : e.direction === "edges" ? "normalize(n+1e-5)" : `vec2(${f(Math.cos(e.angle))},${f(Math.sin(e.angle))})`;
    const v = e.lifeVariation;
    emit = `float L=max(.05,${f(e.life)}*(${f(1 - 0.6 * v)}+${f(1.2 * v)}*r1));
float C=${stream ? "L" : `max(${f(e.period)},L)`};float P=r0*${stream ? "C" : f(e.period * 0.1)};
float x=(t-${f(e.prewarm ? 0 : e.delay)}-P)/C,k=floor(x),age=(x-k)*C,a=age/L;
float g=h(i+k*7.31);
if(a>=1.${e.prewarm ? "" : `||k<0.||g>=smoothstep(0.,${f(Math.max(e.ramp, 0.001))},P+k*C)`}){gl_PointSize=0.;gl_Position=vec4(2.);return;}
float c1=h(g*91.+1.),c2=h(g*53.+2.);
float A=(c1*2.-1.)*${f(e.spread)};vec2 V=mat2(cos(A),sin(A),-sin(A),cos(A))*${dir};
float aa=${e.reverse ? "1.-a" : "a"},T=aa*L;
float fl=${Math.abs(e.drag) < 0.02 ? "aa" : `(1.-exp(${f(-e.drag)}*aa))/${f(1 - Math.exp(-e.drag))}`};
p+=V*${f(e.reach)}*max(.15,1.+(c2*2.-1.)*${f(e.speedVariation)})*fl+vec2(${f(e.wind[0])},${f(e.wind[1])})*T;\n`;
    if (e.gravity) emit += `p.y-=${f(0.5 * e.gravity)}*T*T;\n`;
    if (e.turbulence > 0.001) emit += `vec2 z=p*${f(e.turbulenceScale * 3)};p+=vec2(sin(z.y+t*.7+c1*6.),cos(z.x-t*.6+c2*6.))*${f(e.turbulence * e.reach * 0.2)}*aa;\n`;
    if (Math.abs(e.swirl) > 1e-4) emit += `float W=${f(e.swirl)}*aa;p=O+mat2(cos(W),sin(W),-sin(W),cos(W))*(p-O);\n`;
    emit += `sz*=${f(e.size)}*mix(${f(e.sizeStart)},${f(e.sizeEnd)},smoothstep(0.,1.,a))*(1.+(c2*2.-1.)*${f(e.sizeVariation)});
al*=${f(e.opacity * Math.min(1, e.intensity))}*smoothstep(0.,${f(Math.max(e.fadeIn, 0.001))},a)*(1.-smoothstep(${f(1 - Math.max(e.fadeOut, 0.001))},1.,a));\n`;
    if (e.twinkle) emit += `al*=1.-${f(e.twinkle)}*(.5+.5*sin(t*(3.+6.*c2)+r0*40.));\n`;
    if (e.tintAmount) {
      const n = parseInt(e.tint.slice(1), 16);
      emit += `col=mix(col,vec3(${f((n >> 16) / 255)},${f(((n >> 8) & 255) / 255)},${f((n & 255) / 255)}),${f(e.tintAmount)}*smoothstep(0.,1.,a));\n`;
    }
  }

  const vs = `#version 300 es
in vec3 q;in vec2 n;in vec4 c;uniform vec2 R;uniform float t,S;uniform int E;out vec4 o;
float h(float k){return fract(sin(k*12.9898)*43758.5453);}
void main(){float i=float(gl_VertexID),r0=h(i+.1),r1=h(i+17.3),r2=h(i+41.7);
vec2 p=q.xy,O=vec2(${f(t.x)},${f(t.y)});float sz=q.z,al=c.a*${f(layer.opacity * layer.appearance.opacity)};vec3 col=c.rgb;
if(E==0){
${disp}}${emit ? `else{\n${emit}}` : ""}
gl_Position=vec4(p*S*2./R,0.,1.);gl_PointSize=max(1.,sz*${f(size)}*S);o=vec4(col,al);}`;
  const fs = `#version 300 es
precision mediump float;in vec4 o;out vec4 O;
void main(){float a=o.a*(1.-smoothstep(.6,1.,length(gl_PointCoord*2.-1.)));O=vec4(o.rgb*a,a);}`;

  const js = `(() => {
const host = document.querySelector("[data-particles]");
const cv = host.appendChild(document.createElement("canvas"));
const gl = cv.getContext("webgl2");
if (!gl) return;
const bin = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const prog = gl.createProgram();
[[gl.VERTEX_SHADER, ${JSON.stringify(vs)}], [gl.FRAGMENT_SHADER, ${JSON.stringify(fs)}]].forEach(([type, src]) => {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
});
gl.linkProgram(prog); gl.useProgram(prog);
const attr = (name, data, count, type, norm, stride, offset) => {
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const l = gl.getAttribLocation(prog, name);
  if (l < 0) return;
  gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, count, type, norm, stride, offset);
};
const P = new Int16Array(bin("${b64(pos)}").buffer);
const F = Float32Array.from(P, (v) => v / 8000);
attr("q", F, 3, gl.FLOAT, false, 20, 0);
attr("n", F, 2, gl.FLOAT, false, 20, 12);
attr("c", bin("${b64(col)}"), 4, gl.UNSIGNED_BYTE, true, 0, 0);
const u = (n) => gl.getUniformLocation(prog, n);
const R = u("R"), T = u("t"), S = u("S"), E = u("E");
gl.enable(gl.BLEND);
gl.blendFunc(gl.ONE, ${layer.appearance.blend === "additive" ? "gl.ONE" : "gl.ONE_MINUS_SRC_ALPHA"});
new ResizeObserver(() => {
  const k = Math.min(2, devicePixelRatio || 1);
  cv.width = host.clientWidth * k; cv.height = host.clientHeight * k;
  gl.viewport(0, 0, cv.width, cv.height);
}).observe(host);
let visible = true;
new IntersectionObserver(([x]) => { visible = x.isIntersecting; }).observe(host);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const frame = (ms) => {
  requestAnimationFrame(frame);
  if (!visible) return;
  gl.uniform2f(R, cv.width, cv.height);
  gl.uniform1f(T, still ? 8 : ms / 1000);
  gl.uniform1f(S, Math.min(cv.height / 2.1, cv.width / ${f(2.1 * b.aspect)}));
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform1i(E, 0); gl.drawArrays(gl.POINTS, 0, ${b.count});
  ${M ? `gl.uniform1i(E, 1); gl.drawArrays(gl.POINTS, ${b.count}, ${M});` : ""}
};
requestAnimationFrame(frame);
})();
`;
  const css = `[data-particles]{width:100%;height:100vh;background:transparent;pointer-events:none}
[data-particles] canvas{display:block;width:100%;height:100%}
`;
  const safe = title.replace(/[<>&"]/g, "");
  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe}</title><link rel="stylesheet" href="style.css"></head>
<body style="margin:0">
<div data-particles role="img" aria-label="${safe}"></div>
<script src="script.js"></script>
</body>
</html>
`;
  return [{ path: "index.html", data: html }, { path: "style.css", data: css }, { path: "script.js", data: js }];
}
