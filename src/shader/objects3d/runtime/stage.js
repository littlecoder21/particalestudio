import { clamp, modelMatrix, qMul, spin } from "./math.js";
import { buildShape } from "./geometry.js";

export const FULL_VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;
export const BACK_FS = `#version 300 es
precision highp float;
in vec3 vN;
out vec4 o;
void main(){ o = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }`;
export const VIEW = 2 * Math.tan(Math.PI / 12) * 10;
const REST = [1, 1, 1];
/* a vector turned by a quaternion */
function turned(q, v) {
  const r = qMul(qMul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [r[0], r[1], r[2]];
}
/* where the mesh is drawn: rotation and scale happen about the pivot, not the middle */
function centre(b) {
  const t = b.o.t;
  if (!t) return b.p;
  const moved = turned(b.dq, [t.piv[0] * t.k[0], t.piv[1] * t.k[1], t.piv[2] * t.k[2]]);
  return [0, 1, 2].map((m) => b.p[m] + b.s * (t.piv[m] - moved[m]));
}
const widest = (o) => (o.t ? Math.max(o.t.k[0], o.t.k[1], o.t.k[2]) : 1);
/* followers ride their parent: nothing else moves them */
const follows = (o) => !!o.t && o.t.parent >= 0;

/* kit: { build: {family: fn}, layout: fn, text?: fn, area?, pointer?, maxDpr?, onSelect?, onMove?, onError? } */
export function createStage(canvas, kit) {
  const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /* pointer events can be read from a section that holds its own content: there only objects can be grabbed */
  const area = kit.area || canvas, shared = area !== canvas;
  const proj = new Float32Array(16);
  let programs = new Map(), meshes = new Map(), skins = [];
  let scene = null, bodies = [], targets = null, textTex = null, drag = null, hover = null;
  let W = 1, H = 1, dpr = 1, BW = 1, BH = 1, viewW = VIEW;
  let clock = 0, last = 0, raf = 0, on = true, visible = true, quality = 1, ema = 1 / 60, frames = 0;

  function program(vs, fs) {
    const key = vs + fs;
    let e = programs.get(key);
    if (e) return e;
    const p = gl.createProgram();
    const shaders = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    e = { p, shaders, set: null, failed: false };
    programs.set(key, e);
    return e;
  }
  /* non-blocking where the driver can compile in the background */
  function ready(e) {
    if (e.set) return true;
    if (e.failed || (parallel && !gl.getProgramParameter(e.p, parallel.COMPLETION_STATUS_KHR))) return false;
    if (!gl.getProgramParameter(e.p, gl.LINK_STATUS)) {
      e.failed = true;
      const log = gl.getShaderInfoLog(e.shaders[1]) || gl.getShaderInfoLog(e.shaders[0]) || gl.getProgramInfoLog(e.p);
      if (kit.onError) kit.onError(log);
      else console.error(log);
      return false;
    }
    const types = { [gl.FLOAT]: "uniform1fv", [gl.FLOAT_VEC2]: "uniform2fv", [gl.FLOAT_VEC3]: "uniform3fv", [gl.FLOAT_VEC4]: "uniform4fv" };
    e.set = {};
    for (let i = 0; i < gl.getProgramParameter(e.p, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(e.p, i), at = gl.getUniformLocation(e.p, info.name), fn = types[info.type];
      if (info.type === gl.FLOAT_MAT4) e.set[info.name] = (v) => gl.uniformMatrix4fv(at, false, v);
      else if (fn) e.set[info.name] = (v) => gl[fn](at, typeof v === "number" ? [v] : v);
      else e.set[info.name] = (v) => gl.uniform1i(at, v);
    }
    return true;
  }
  function use(e, values) {
    gl.useProgram(e.p);
    for (const k in values) if (e.set[k]) e.set[k](values[k]);
  }
  function full() {
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function texture(w, h, wrap) {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  function frameBuffer(tex, color, depth) {
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (tex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (color) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    return f;
  }
  function renderBuffer(format, samples) {
    const r = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, r);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, BW, BH);
    return r;
  }
  function makeTargets() {
    if (targets) {
      targets.fbos.forEach((f) => gl.deleteFramebuffer(f));
      targets.rbs.forEach((r) => gl.deleteRenderbuffer(r));
      targets.tex.forEach((t) => gl.deleteTexture(t));
    }
    const samples = Math.min(W < 700 ? 2 : 4, gl.getParameter(gl.MAX_SAMPLES));
    const color = renderBuffer(gl.RGBA8, samples), depth = renderBuffer(gl.DEPTH_COMPONENT24, samples), backDepth = renderBuffer(gl.DEPTH_COMPONENT24, 0);
    const sceneTex = texture(BW, BH, gl.CLAMP_TO_EDGE), backTex = texture(BW, BH, gl.CLAMP_TO_EDGE);
    const msaa = frameBuffer(null, color, depth), resolve = frameBuffer(sceneTex), back = frameBuffer(backTex, null, backDepth);
    targets = { msaa, resolve, back, sceneTex, backTex, fbos: [msaa, resolve, back], rbs: [color, depth, backDepth], tex: [sceneTex, backTex] };
  }
  function paintBackdrop() {
    if (!scene || !scene.text || !kit.text) return;
    const c = document.createElement("canvas");
    c.width = BW;
    c.height = BH;
    kit.text(c.getContext("2d"), BW, BH, scene.text);
    if (!textTex) textTex = texture(1, 1, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  function resize() {
    const r = canvas.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    W = r.width;
    H = r.height;
    viewW = (VIEW * W) / H;
    dpr = Math.min(devicePixelRatio || 1, W < 700 ? 1.5 : 1.75, kit.maxDpr || 2) * quality;
    const w = Math.round(W * dpr), h = Math.round(H * dpr);
    if (targets && w === BW && h === BH) return;
    BW = canvas.width = w;
    BH = canvas.height = h;
    makeTargets();
    paintBackdrop();
  }
  function mesh(spec) {
    let m = meshes.get(spec);
    if (m) return m;
    const data = buildShape(kit.build, spec);
    const vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12);
    }
    gl.bindVertexArray(null);
    m = { vao, buffer, count: data.length / 9 };
    meshes.set(spec, m);
    return m;
  }
  /* meshes of shapes that left the scene give their GPU memory back */
  function dispose(keep) {
    meshes.forEach((m, spec) => {
      if (keep.includes(spec)) return;
      gl.deleteVertexArray(m.vao);
      gl.deleteBuffer(m.buffer);
      meshes.delete(spec);
    });
  }
  function set(next) {
    const textChanged = !scene || scene.text !== next.text;
    scene = next;
    dispose(next.shapes);
    const old = new Map(bodies.map((b) => [b.id, b]));
    bodies = scene.objects.map((o, i) => {
      const b = old.get(o.id) || {
        id: o.id, p: [(i - scene.objects.length / 2) * 0.4, -3 - i * 0.3, 0], v: [0, 0, 0], s: 0.1,
        q: spin([0, 0, 0, 1], [Math.cos(i * 2.1), Math.sin(i * 1.7), 0.4], 0.9), w: [0, 0, 0], lag: [0, 0, 0], lv: [0, 0, 0], hot: 0, free: 0,
      };
      b.o = o;
      return b;
    });
    for (const pr of scene.programs) {
      program(pr.vs, pr.fs);
      if (pr.back) program(pr.vs, BACK_FS);
    }
    const size = W < 700 || scene.skins.length > 2 ? 512 : 768;
    scene.skins.forEach((k, i) => {
      program(FULL_VS, k.fs);
      if (skins[i] && skins[i].size === size) return;
      if (skins[i]) {
        gl.deleteTexture(skins[i].tex);
        gl.deleteFramebuffer(skins[i].fbo);
      }
      const tex = texture(size, size, gl.MIRRORED_REPEAT);
      skins[i] = { tex, size, fbo: frameBuffer(tex) };
    });
    if (textChanged) paintBackdrop();
    run();
  }
  function screenOf(b) {
    const c = b.c || b.p, k = 10 / Math.max(1, 10 - c[2]);
    return [((c[0] * k) / viewW + 0.5) * W, (0.5 - (c[1] * k) / VIEW) * H, ((b.s * widest(b.o) * k) / VIEW) * H * 0.6];
  }
  function step(dt) {
    const n = bodies.length;
    bodies.forEach((b, i) => {
      const f = kit.layout(b.o, i, n, clock, W / H), k = (10 - f[3]) / 10;
      const goal = [(f[0] - 0.5) * viewW * k, (0.5 - f[1]) * VIEW * k + Math.sin(clock * 0.9 + i * 1.3) * 0.08 * scene.float, f[3]];
      const size = f[2] * VIEW * k, t = b.o.t, fixed = !!t && t.hold === 1;
      b.off = t ? (t.local ? turned(t.q, t.off) : t.off) : null;
      /* held objects do not bob; home is the layout spot before any offset of the object's own */
      if (fixed) goal[1] -= Math.sin(clock * 0.9 + i * 1.3) * 0.08 * scene.float;
      b.home = goal.slice();
      if (b.off) for (let m = 0; m < 3; m++) goal[m] += b.off[m];
      b.goal = goal;
      const held = drag !== null && drag.b === b;
      b.free = Math.max(0, b.free - dt);
      if (held) {
        for (let m = 0; m < 3; m++) b.v[m] *= Math.exp(-8 * dt);
      } else if (fixed) {
        const ease = 1 - Math.exp(-14 * dt);
        for (let m = 0; m < 3; m++) {
          b.p[m] += (goal[m] - b.p[m]) * ease;
          b.v[m] = 0;
        }
      } else {
        if (scene.drop) {
          b.v[1] -= 9 * dt;
          b.v[2] += (-b.p[2] * 8 - b.v[2] * 4) * dt;
        } else {
          const pull = b.free > 0 ? 1.5 : 18, damp = Math.exp(-(b.free > 0 ? 1.1 : 6.5) * dt);
          for (let m = 0; m < 3; m++) b.v[m] = (b.v[m] + (goal[m] - b.p[m]) * pull * dt) * damp;
        }
        for (let m = 0; m < 3; m++) b.p[m] += b.v[m] * dt;
      }
      if (!fixed && (scene.drop || b.free > 0)) {
        const r = b.s * 0.55, wall = Math.max(0, viewW / 2 - r), floor = (scene.ground ? scene.ground.y : -VIEW / 2) + r;
        if (Math.abs(b.p[0]) > wall) {
          b.p[0] = Math.sign(b.p[0]) * wall;
          b.v[0] *= -0.7;
        }
        if (b.p[1] < floor) {
          b.p[1] = floor;
          if (b.v[1] < -1) b.lv[1] -= b.v[1] * 0.4;
          b.v[1] = Math.abs(b.v[1]) * 0.45;
          b.v[0] *= 0.97;
          b.w = b.w.map((x) => x * 0.92);
        }
        if (b.p[1] > VIEW / 2 - r && b.v[1] > 0) b.v[1] *= -0.6;
      }
      b.s += (size - b.s) * (1 - Math.exp(-7 * dt));
      const turn = scene.drop || held || still || fixed ? 0 : scene.spin;
      const base = [(0.18 + (i % 3) * 0.06) * turn, (0.42 - (i % 2) * 0.7) * turn, 0.05 * turn];
      const ease = 1 - Math.exp(-(held ? 6 : 1.4) * dt);
      b.w = b.w.map((x, m) => x + (base[m] - x) * ease);
      if (fixed) {
        /* unwind to square, so the angle on screen is the angle that was set */
        const near = 1 - Math.exp(-10 * dt), sign = b.q[3] < 0 ? -1 : 1;
        const q = b.q.map((x, m) => x * sign + ((m === 3 ? 1 : 0) - x * sign) * near), l = Math.hypot(q[0], q[1], q[2], q[3]);
        b.q = q.map((x) => x / l);
        b.w = [0, 0, 0];
      } else b.q = spin(b.q, b.w, dt);
      /* a soft spring the surface hangs on, used by jelly-like materials */
      for (let m = 0; m < 3; m++) {
        b.lv[m] += ((clamp(b.v[m] * 0.05, -0.4, 0.4) - b.lag[m]) * 190 - b.lv[m] * 7) * dt;
        b.lag[m] += b.lv[m] * dt;
      }
      b.hot += ((hover === b || held ? 1 : 0) - b.hot) * (1 - Math.exp(-10 * dt));
    });
    bodies.forEach((b) => {
      b.tq = b.o.t ? b.o.t.q : [0, 0, 0, 1];
      b.dq = b.o.t ? qMul(b.q, b.o.t.q) : b.q;
    });
    /* A follower keeps its place beside the parent, and the parent's set rotation and scale swing it round. Idle spin
       stays each object's own. Parents are placed first, however long the chain is. */
    const placed = new Set();
    const attach = (b) => {
      if (placed.has(b)) return;
      placed.add(b);
      const lead = follows(b.o) ? bodies[b.o.t.parent] : null;
      if (!lead) return;
      attach(lead);
      const k = lead.o.t ? lead.o.t.k : REST;
      const rel = turned(lead.tq, [0, 1, 2].map((m) => (b.goal[m] - lead.home[m]) * k[m]));
      b.p = [0, 1, 2].map((m) => lead.p[m] + rel[m]);
      b.v = [0, 0, 0];
      b.dq = qMul(lead.tq, b.dq);
      b.tq = qMul(lead.tq, b.tq);
    };
    bodies.forEach(attach);
    bodies.forEach((b) => {
      b.c = centre(b);
    });
    if (!scene.collide) return;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const A = bodies[i], B = bodies[j];
      if (follows(A.o) || follows(B.o)) continue;
      const d = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]];
      const len = Math.hypot(d[0], d[1], d[2]) || 0.001, min = (A.s + B.s) * 0.48;
      if (len >= min) continue;
      const push = (min - len) * 0.5, u = [d[0] / len, d[1] / len];
      const rel = (B.v[0] - A.v[0]) * u[0] + (B.v[1] - A.v[1]) * u[1];
      for (const [body, sign] of [[A, -1], [B, 1]]) {
        if ((drag && drag.b === body) || body.o.lock || (body.o.t && body.o.t.hold)) continue;
        for (let m = 0; m < 2; m++) {
          body.p[m] += sign * u[m] * push;
          if (rel < 0) body.v[m] -= sign * u[m] * rel * 0.8;
          if (rel < -1) body.lv[m] -= sign * u[m] * rel * 0.3;
        }
        body.w[2] += sign * push * 3;
      }
    }
  }
  function resolve(x0, y0, x1, y1) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.msaa);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, targets.resolve);
    gl.blitFramebuffer(x0, y0, x1, y1, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  function bind(unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }
  function paintSkins() {
    bind(2, null);
    scene.skins.forEach((k, i) => {
      const e = program(FULL_VS, k.fs), slot = skins[i];
      if (!ready(e)) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, slot.fbo);
      gl.viewport(0, 0, slot.size, slot.size);
      use(e, k.u);
      use(e, { uRes: [slot.size, slot.size], uTime: 7 + clock * k.speed, uRot: k.rot + clock * k.spin, uPalShift: k.shift + clock * k.cycle * 0.08 });
      full();
    });
  }
  function draw(b) {
    const o = b.o;
    let pr = scene.programs[o.m], main = program(pr.vs, pr.fs), back = pr.back ? program(pr.vs, BACK_FS) : null;
    if (ready(main) && (!back || ready(back))) b.pr = pr;
    else {
      /* keep the last finish on screen while a new shader compiles */
      if (!b.pr) return;
      pr = b.pr;
      main = program(pr.vs, pr.fs);
      back = pr.back ? program(pr.vs, BACK_FS) : null;
      if (!ready(main) || (back && !ready(back))) return;
    }
    const [sx, sy, r] = screenOf(b), R = r * 2.4;
    const x0 = clamp(Math.floor((sx - R) * dpr), 0, BW), x1 = clamp(Math.ceil((sx + R) * dpr), 0, BW);
    const y0 = clamp(Math.floor((H - sy - R) * dpr), 0, BH), y1 = clamp(Math.ceil((H - sy + R) * dpr), 0, BH);
    if (x1 <= x0 || y1 <= y0) return;
    const M = modelMatrix(b.dq || b.q, b.c || b.p, b.s * (1 + b.hot * 0.05)), k = o.t ? o.t.k : REST;
    if (o.t) for (let c = 0; c < 3; c++) for (let row = 0; row < 3; row++) M[c * 4 + row] *= k[c];
    const lag = [0, 4, 8].map((c) => (M[c] * b.lag[0] + M[c + 1] * b.lag[1] + M[c + 2] * b.lag[2]) / (Math.hypot(M[c], M[c + 1], M[c + 2]) || 1));
    const values = {
      uProj: proj, uModel: M, uInv: o.t ? k.map((x) => 1 / (x * x)) : REST, uTime: clock, uP: o.p, uLag: lag, uShell: 0, uTint: o.tint, uMix: o.mix, uScale: o.scale,
      uRes: [BW, BH], uCenter: [sx * dpr, (H - sy) * dpr], uPx: r * dpr, uHot: b.hot, uScene: 0, uBack: 1, uSkin: 2,
      ...o.fx, ...scene.light,
    };
    const m = mesh(scene.shapes[o.g]);
    gl.viewport(0, 0, BW, BH);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.bindVertexArray(m.vao);
    bind(0, null);
    bind(1, null);
    bind(2, o.k < 0 ? null : skins[o.k].tex);
    if (back) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, targets.back);
      gl.depthFunc(gl.GREATER);
      gl.cullFace(gl.FRONT);
      gl.clearColor(0.5, 0.5, 0, 1);
      gl.clearDepth(0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      use(back, values);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.msaa);
    gl.depthFunc(gl.LESS);
    gl.cullFace(gl.BACK);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    bind(0, targets.sceneTex);
    bind(1, back ? targets.backTex : null);
    use(main, values);
    const glow = () => {
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.depthMask(false);
    };
    if (pr.add) {
      glow();
      gl.disable(gl.CULL_FACE);
    }
    gl.drawArrays(gl.TRIANGLES, 0, m.count);
    if (pr.shells) {
      glow();
      for (let i = 1; i <= pr.shells; i++) {
        if (main.set.uShell) main.set.uShell(i / pr.shells);
        gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
    }
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    bind(0, null);
    bind(1, null);
    resolve(x0, y0, x1, y1);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
  }
  /* each object's shade on the floor, thrown away from the key light and fading with height */
  function shadows(g) {
    const out = new Float32Array(48);
    bodies.slice(0, 12).forEach((b, i) => {
      const c = b.c || b.p, size = b.s * widest(b.o);
      const height = c[1] - g.y, lift = Math.max(0, height);
      const sunk = clamp(1 + height / Math.max(0.2, size * 0.5), 0, 1);
      out.set([
        c[0] - (g.light[0] / g.light[1]) * lift * 0.6,
        c[2] - (g.light[2] / g.light[1]) * lift * 0.6,
        size * 0.55 * (1 + g.softness * lift * 0.3),
        (g.intensity * sunk) / (1 + lift * 0.22),
      ], i * 4);
    });
    return out;
  }
  function render() {
    const f = 1 / Math.tan(Math.PI / 12);
    proj.set([(f * H) / W, 0, 0, 0, 0, f, 0, 0, 0, 0, -40.1 / 39.9, -1, 0, 0, -8 / 39.9, 0]);
    paintSkins();
    gl.bindFramebuffer(gl.FRAMEBUFFER, targets.msaa);
    gl.viewport(0, 0, BW, BH);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const bd = scene.backdrop;
    if (bd) {
      const e = program(FULL_VS, bd.fs);
      if (ready(e)) {
        bind(2, bd.skin < 0 ? null : skins[bd.skin].tex);
        bind(3, scene.text ? textTex : null);
        const g = scene.ground;
        use(e, { uBg: scene.bg, uBg2: scene.bg2, uRes: [BW, BH], uTime: clock, uSkin: 2, uText: 3 });
        if (g) use(e, { uView: VIEW, uFloor: [g.y, g.softness], uFloorColor: g.color, "uShadow[0]": shadows(g) });
        full();
      }
    }
    resolve(0, 0, BW, BH);
    for (const b of [...bodies].sort((a, c) => (a.c || a.p)[2] - (c.c || c.p)[2])) draw(b);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, targets.resolve);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.blitFramebuffer(0, 0, BW, BH, 0, 0, BW, BH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    if (!targets) resize();
    if (!scene || !targets || gl.isContextLost()) return;
    clock += dt;
    step(dt);
    render();
    /* trade resolution for frame rate on slower devices */
    ema += (dt - ema) * 0.05;
    if (++frames < 90) return;
    frames = 0;
    if (ema > 1 / 42 && quality > 0.55) {
      quality *= 0.85;
      resize();
    } else if (ema < 1 / 57 && quality < 1) {
      quality = Math.min(1, quality * 1.1);
      frames = -400;
      resize();
    }
  }
  function run() {
    const should = on && visible && !document.hidden;
    if (should && !raf) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!should && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  /* ── pointer: hover, grab, throw, tap ── */
  function at(e) {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function pick(x, y) {
    let best = null;
    for (const b of bodies) {
      const [sx, sy, r] = screenOf(b);
      if (Math.hypot(x - sx, y - sy) < Math.max(r, 24) && (!best || b.p[2] > best.p[2])) best = b;
    }
    return best;
  }
  /* links, buttons and fields keep their clicks */
  function busy(e) {
    return shared && !!e.target.closest && !!e.target.closest("a,button,input,select,textarea,label,summary,[contenteditable],[role=button]");
  }
  function down(e) {
    if (e.button || busy(e)) return;
    const [x, y] = at(e);
    const b = pick(x, y);
    /* locked and following objects can be chosen but not dragged */
    if (b && (b.o.lock || follows(b.o))) {
      if (kit.onSelect) kit.onSelect(b.id);
      return;
    }
    /* empty space turns everything, but not when it is part of someone else's content */
    if (!b && (e.pointerType === "touch" || (shared && e.target !== canvas))) return;
    e.preventDefault();
    drag = { b, x, y, t: performance.now(), moved: 0 };
    try {
      area.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer can already be gone */
    }
    if (!b) return;
    b.v = [0, 0, 0];
    area.style.cursor = "grabbing";
    if (kit.onSelect) kit.onSelect(b.id);
  }
  function move(e) {
    const [x, y] = at(e);
    if (!drag) {
      hover = e.pointerType === "touch" || busy(e) ? null : pick(x, y);
      if (hover && (hover.o.lock || follows(hover.o))) hover = null;
      area.style.cursor = hover ? "grab" : "";
      return;
    }
    const now = performance.now(), dt = Math.max(8, now - drag.t) / 1000, dx = x - drag.x, dy = y - drag.y, b = drag.b;
    if (b) {
      const k = (10 - b.p[2]) / 10, wx = (dx / W) * viewW * k, wy = (-dy / H) * VIEW * k;
      b.p[0] += wx;
      b.p[1] += wy;
      b.v = [clamp(wx / dt, -14, 14), clamp(wy / dt, -14, 14), 0];
      b.w = [clamp((-wy / dt) * 1.6, -12, 12), clamp((wx / dt) * 1.6, -12, 12), b.w[2]];
    } else {
      for (const other of bodies) other.w = [other.w[0] + dy * 0.03, other.w[1] + dx * 0.03, other.w[2]];
    }
    drag.moved += Math.hypot(dx, dy);
    drag.x = x;
    drag.y = y;
    drag.t = now;
  }
  function up(e) {
    if (!drag) return;
    const { b, moved, t } = drag;
    drag = null;
    area.style.cursor = "";
    if (!b) return;
    if (performance.now() - t > 90) b.v = [0, 0, 0];
    if (e.type === "pointerup" && moved < 6) {
      b.w = [3, 7, 1];
      b.lv = [1.6, 2.6, 0];
      return;
    }
    b.free = 1.4;
    if (!scene.free || bodies.length < 2) return;
    /* free layout: the object stays where it was thrown */
    /* the layout spot is where it was let go, less any offset it carries */
    const off = b.off || [0, 0, 0], sx = ((b.p[0] - off[0]) / viewW + 0.5) * W, sy = (0.5 - (b.p[1] - off[1]) / VIEW) * H;
    if (b.o.t && b.o.t.hold) b.v = [0, 0, 0];
    const x = clamp((sx + (b.v[0] / viewW) * W * 0.2) / W, 0.08, 0.92), y = clamp((sy - (b.v[1] / VIEW) * H * 0.2) / H, 0.1, 0.9);
    for (const other of bodies) {
      let lead = other;
      for (let hop = 0; hop < bodies.length && follows(lead.o) && lead !== b; hop++) lead = bodies[lead.o.t.parent];
      if (lead !== b || other === b) continue;
      other.o.x += x - b.o.x;
      other.o.y += y - b.o.y;
    }
    b.o.x = x;
    b.o.y = y;
    b.free = 0;
    if (kit.onMove) kit.onMove(b.id, b.o.x, b.o.y);
  }
  function touch(e) {
    const [x, y] = at(e.touches[0]), b = busy(e) ? null : pick(x, y);
    if (b && !b.o.lock && !follows(b.o)) e.preventDefault();
  }
  function leave() {
    if (!drag) hover = null;
  }
  function lost(e) {
    e.preventDefault();
  }
  function restored() {
    programs = new Map();
    meshes = new Map();
    skins = [];
    targets = null;
    textTex = null;
    resize();
    const current = scene;
    scene = null;
    if (current) set(current);
  }
  const events = kit.pointer === false ? [] : [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up], ["pointerleave", leave], ["touchstart", touch]];
  for (const [name, fn] of events) area.addEventListener(name, fn, { passive: false });
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  const sizes = new ResizeObserver(() => {
    resize();
    if (scene && targets) render();
  });
  sizes.observe(canvas);
  const seen = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    run();
  });
  seen.observe(canvas);
  document.addEventListener("visibilitychange", run);
  resize();

  const stage = {
    set,
    setActive(value) {
      on = value;
      run();
    },
    kick() {
      for (const b of bodies) {
        b.free = 0;
        b.w = b.w.map(() => (Math.random() - 0.5) * 7);
        b.lv = [(Math.random() - 0.5) * 3, Math.random() * 3, 0];
        if (scene.drop) b.v = [(Math.random() - 0.5) * 4, 2 + Math.random() * 3, 0];
      }
    },
    destroy() {
      on = false;
      run();
      sizes.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", run);
      for (const [name, fn] of events) area.removeEventListener(name, fn);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      programs.forEach((e) => gl.deleteProgram(e.p));
      dispose([]);
    },
  };
  /* preview-only:start — the studio's Image and Video export tabs; left out of exported code */
  stage.lock = (value) => {
    /* a recording keeps one resolution from start to end */
    frames = value ? -Infinity : 0;
  };
  stage.snapshot = (width, height, type = "image/png") => new Promise((done) => {
    if (!scene || !targets) {
      canvas.toBlob(done, type, 0.95);
      return;
    }
    const before = { W, H, BW, BH, viewW };
    const poses = bodies.map((b) => ({ p: [...b.p], v: [...b.v], w: [...b.w], lv: [...b.lv], s: b.s }));
    const fit = Math.min(1, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) / Math.max(width, height));
    const w = Math.round(width * fit), h = Math.round(height * fit);
    const custom = w > 0 && h > 0 && (w !== BW || h !== BH);
    const resizeTo = (bw, bh) => {
      BW = canvas.width = bw;
      BH = canvas.height = bh;
      makeTargets();
      paintBackdrop();
    };
    if (custom) {
      W = w / dpr;
      H = h / dpr;
      viewW = (VIEW * W) / H;
      /* lay the objects out again for the new shape of the picture */
      bodies.forEach((b, i) => {
        const f = kit.layout(b.o, i, bodies.length, clock, W / H), k = (10 - f[3]) / 10;
        if (scene.drop) b.p[0] *= viewW / before.viewW;
        else b.p = [(f[0] - 0.5) * viewW * k, (0.5 - f[1]) * VIEW * k + Math.sin(clock * 0.9 + i * 1.3) * 0.08 * scene.float, f[3]];
        b.s = f[2] * VIEW * k;
      });
      step(0);
      resizeTo(w, h);
    }
    render();
    let picture = canvas;
    if (type === "image/jpeg") {
      /* JPG has no transparency: put the scene colour behind */
      picture = document.createElement("canvas");
      picture.width = BW;
      picture.height = BH;
      const ctx = picture.getContext("2d");
      ctx.fillStyle = `rgb(${scene.bg.map((v) => Math.round(v * 255)).join(",")})`;
      ctx.fillRect(0, 0, BW, BH);
      ctx.drawImage(canvas, 0, 0);
    }
    picture.toBlob(done, type, 0.95);
    if (!custom) return;
    ({ W, H, viewW } = before);
    bodies.forEach((b, i) => Object.assign(b, poses[i]));
    resizeTo(before.BW, before.BH);
    render();
  });
  /* preview-only:end */
  return stage;
}
