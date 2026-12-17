/*
 * Particle Studio — Canvas 2D website runtime.
 *
 * Interaction and lifecycle around the shared particle core (createCanvasCore, inlined above this file in the export).
 * No dependencies, no WebGL. Features: responsive canvas, transparent background, mouse and touch orbit with
 * inertia, wheel / pinch zoom, pointer forces, tap pulse, optional auto-rotation, breathing, reduced-motion support,
 * pause when hidden or off-screen, device-pixel-ratio cap with gentle adaptive resolution, and a destroy() that
 * removes every listener and observer.
 *
 *   <div data-particle-canvas></div>
 *   <script src="particle-scene.js"></script>   defines window.PARTICLE_CANVAS_SCENE
 *   <script src="particle-canvas.js"></script>  mounts every [data-particle-canvas]
 *
 * Or by hand:  const scene = ParticleCanvas.create(element, PARTICLE_CANVAS_SCENE, { autoRotate: false });
 */
(function () {
  "use strict";
  var TAU = Math.PI * 2;
  var clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };

  function bytes(b64) { var s = atob(b64), n = s.length, out = new Uint8Array(n); for (var i = 0; i < n; i++) out[i] = s.charCodeAt(i); return out; }
  function rgb(hex) { var h = String(hex).replace("#", ""); if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; var v = parseInt(h.slice(0, 6), 16); return isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : [255, 255, 255]; }
  function sample(stops, t) {
    var s = stops.slice().sort(function (a, b) { return a.t - b.t; }), c = s.map(function (p) { return rgb(p.color); });
    if (s.length === 1) return c[0];
    t = clamp(t, 0, 1); if (t <= s[0].t) return c[0];
    for (var i = 1; i < s.length; i++) if (t <= s[i].t) { var k = (t - s[i - 1].t) / Math.max(1e-6, s[i].t - s[i - 1].t), a = c[i - 1], b = c[i]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
    return c[c.length - 1];
  }
  function bake(palettes) {
    var out = new Uint8Array(256 * 4 * 4);
    for (var r = 0; r < 4; r++) { var stops = palettes[Math.min(r, palettes.length - 1)]; for (var i = 0; i < 256; i++) { var c = sample(stops, i / 255), o = (r * 256 + i) * 4; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255; } }
    return out;
  }

  /** Unpacks the planar binary block written by the exporter. */
  function decode(scene) {
    var c = scene.config, n = c.count, u8 = bytes(scene.data), ex = c.extent, o = 0;
    var q = new Int16Array(u8.buffer.slice(0, n * 6)), pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3); o = n * 6;
    for (var i = 0; i < n * 3; i++) pos[i] = (q[i] / 32767) * ex;
    for (i = 0; i < n * 3; i++) { var v = u8[o + i]; nrm[i] = (v > 127 ? v - 256 : v) / 127; } o += n * 3;
    function plane(scale) { var a = new Float32Array(n); for (var j = 0; j < n; j++) a[j] = (u8[o + j] / 255) * scale; o += n; return a; }
    var t = plane(1), size = plane(c.sizeMax), alpha = plane(c.alphaMax), phase = plane(1), layer = u8.slice(o, o + n); o += n;
    var d = { n: n, pos: pos, nrm: nrm, t: t, size: size, alpha: alpha, phase: phase, layer: layer, apSize: null, apAlpha: null, halo: null };
    if (c.ap && c.ap.on) { d.apSize = plane(c.ap.sizeMax); d.apAlpha = plane(c.ap.alphaMax); d.halo = u8.slice(o, o + n); o += n; }
    return d;
  }

  function create(container, scene, userOptions) {
    var cfg = scene.config, o = {}, k;
    for (k in cfg.options) o[k] = cfg.options[k];
    for (k in (userOptions || {})) o[k] = userOptions[k];
    var d = decode(scene), n = o.maxParticles > 0 ? Math.min(d.n, o.maxParticles) : d.n;
    var look = cfg.look, cam = cfg.camera, ap = cfg.ap || { on: false };
    var lut = bake(cfg.palettes), core = createCanvasCore();

    var canvas = document.createElement("canvas");
    canvas.className = "pc-canvas";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", o.label || cfg.name || "Interactive 3D particle scene");
    canvas.style.cssText = "display:block;width:100%;height:100%;outline:none;touch-action:" + (o.interaction ? (o.touch === "capture" ? "none" : "pan-y") : "auto") + ";" + (o.interaction ? "cursor:grab;" : "pointer-events:none;");
    if (o.interaction) canvas.tabIndex = 0;
    container.appendChild(canvas);
    var ctx = canvas.getContext("2d", { alpha: true });
    var glow = document.createElement("canvas"), gctx = glow.getContext("2d");

    var reduce = !!(o.respectReducedMotion !== false && window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    var animated = o.animation !== false && !reduce;
    var yaw = cam.yaw, pitch = cam.pitch, dist = cam.distance, yawVel = animated && o.autoRotate ? cam.autoRotate : 0, pitchVel = 0, auto = animated && o.autoRotate ? cam.autoRotate : 0;
    var tx = cam.target[0], ty = cam.target[1], tz = cam.target[2];
    var W = 1, H = 1, scale = 1, cssW = 0, cssH = 0, history = false, time = 0, lastT = 0, raf = 0, running = false, visible = true, destroyed = false;
    var dragging = false, ptr = { x: 0, y: 0, on: false }, pts = {}, nPts = 0, pinch0 = 0, down = null, pulseX = 0, pulseV = 0;
    var off = new Float32Array(n * 3), cur = new Float32Array(n * 3), kick = new Float32Array(n), maxOff = 0, hitX = 0, hitY = 0, hitZ = 0;
    for (var i = 0; i < n; i++) kick[i] = 0.35 + d.phase[i] * 0.9;
    var rep = o.repel || { tool: "repel", radius: 0.35, strength: 1 };
    var breathe = animated ? (o.breathe || 0) : 0;
    var slow = 0, fast = 0, sinceChange = 0, vkey = "", vgrad = null;

    var f = {
      n: n, pos: d.pos, nrm: d.nrm, t: d.t, size: d.size, alpha: d.alpha, phase: d.phase, layer: d.layer, vel: null, W: 1, H: 1, cx: 0, cy: 0,
      ex: 0, ey: 0, ez: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, ortho: !!cam.ortho, near: Math.max(0.001, cam.near), ps: 1, rollC: 1, rollS: 0,
      focus: cfg.focus, range: cfg.range, baseSize: look.size, sizeVar: ap.on ? ap.sizeVar : look.sizeVar, sizeAtt: !!look.sizeAtt, opacity: look.opacity,
      norm: look.autoNormalize ? Math.min(3, Math.max(0.35, Math.sqrt(80000 / Math.max(1, d.n)))) : 1, colScale: clamp(look.emission * look.exposure, 0.3, 3),
      edge: look.edge, depthFade: look.depthFade, depthColor: look.depthColor, velColor: 0, lighting: look.lighting,
      lx: Math.cos(look.lightEl * Math.PI / 180) * Math.sin(look.lightAz * Math.PI / 180), ly: Math.sin(look.lightEl * Math.PI / 180), lz: Math.cos(look.lightEl * Math.PI / 180) * Math.cos(look.lightAz * Math.PI / 180),
      softness: Math.round(look.softness * 10) / 10, spriteKind: ap.on && ap.profile ? ap.profile : look.shape, layerSize: new Float32Array(cfg.layers.map(function (l) { return l.sizeMul; })), layerOpacity: new Float32Array(cfg.layers.map(function (l) { return l.opacityMul; })),
      lut: lut, lutId: 1, slices: look.blend === "alpha" ? 6 : 1, time: 0, seed: ap.seed || 0, micro: ap.micro || 1,
      apSize: d.apSize, apAlpha: d.apAlpha, halo: d.halo, haloSize: ap.haloSize || 2.6, haloAmount: ap.haloAmount || 0.25, depthCue: ap.depthCue || null, flicker: ap.on ? ap.flicker : 0, pulse: ap.on ? ap.pulse : 0, glint: ap.on ? ap.glint : 0, beamFn: null,
    };
    var comp = look.blend === "additive" ? "lighter" : look.blend === "screen" ? "screen" : "source-over";
    var bg = rgb(look.background), transparent = o.transparent !== undefined ? !!o.transparent : !!look.transparent;

    /* ── size ── */
    function resize() {
      var r = container.getBoundingClientRect(); if (!r.width || !r.height) return;
      cssW = r.width; cssH = r.height;
      var k2 = Math.max(0.25, Math.min(window.devicePixelRatio || 1, o.dprCap || 2) * scale), w = Math.max(2, Math.floor(cssW * k2)), h = Math.max(2, Math.floor(cssH * k2));
      if (w !== W || h !== H || canvas.width !== w) { canvas.width = w; canvas.height = h; W = w; H = h; history = false; vkey = ""; }
      requestDraw();
    }

    /* ── camera ── */
    function basis() {
      var cp = Math.cos(pitch), ex = tx + dist * cp * Math.sin(yaw), ey = ty + dist * Math.sin(pitch), ez = tz + dist * cp * Math.cos(yaw);
      var fx = tx - ex, fy = ty - ey, fz = tz - ez, l = Math.hypot(fx, fy, fz) || 1; fx /= l; fy /= l; fz /= l;
      var rx = -fz, rz = fx; l = Math.hypot(rx, rz) || 1; rx /= l; rz /= l;
      f.ex = ex; f.ey = ey; f.ez = ez; f.fx = fx; f.fy = fy; f.fz = fz; f.rx = rx; f.ry = 0; f.rz = rz;
      f.ux = -rz * fy; f.uy = rz * fx - rx * fz; f.uz = rx * fy;
      f.focus = dist; var th = Math.tan(cam.fov * Math.PI / 360); f.ps = cam.ortho ? H / (2 * dist * th) : H / (2 * th);
    }
    /** Pointer ray ∩ sphere around the target (same picking as the studio). */
    function pick(px, py) {
      var nx = (px / cssW) * 2 - 1, ny = -((py / cssH) * 2 - 1), th = Math.tan(cam.fov * Math.PI / 360), as = cssW / cssH;
      var dx = f.fx + f.rx * nx * th * as + f.ux * ny * th, dy = f.fy + f.ry * nx * th * as + f.uy * ny * th, dz = f.fz + f.rz * nx * th * as + f.uz * ny * th, l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      var ox = f.ex - tx, oy = f.ey - ty, oz = f.ez - tz, R = Math.max(0.3, cfg.range * 1.05), b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - R * R, disc = b * b - c, t = disc >= 0 ? -b - Math.sqrt(disc) : -b;
      hitX = f.ex + dx * t; hitY = f.ey + dy * t; hitZ = f.ez + dz * t;
    }

    /* ── frame ── */
    function update(dt) {
      if (!dragging) { yaw += yawVel * dt; pitch = clamp(pitch + pitchVel * dt, -1.5, 1.5); var e = Math.exp(-dt * 4); yawVel = auto + (yawVel - auto) * e; pitchVel *= e; }
      pitch = clamp(pitch, -1.52, 1.52);
      pulseV += (-70 * pulseX - 8 * pulseV) * dt; pulseX += pulseV * dt;
      if (Math.abs(pulseX) < 1e-4 && Math.abs(pulseV) < 1e-3) pulseX = pulseV = 0;
    }
    function motion(dt) {
      var pulsing = pulseX !== 0, force = o.interaction && ptr.on && rep.tool !== "none";
      if (!breathe && !pulsing && !force && maxOff < 1e-5) { f.pos = d.pos; return; }
      var ease = 1 - Math.exp(-dt * 9), p0 = d.pos, R = rep.radius, push = rep.strength * R * 0.55, mo = 0;
      if (force) pick(ptr.x, ptr.y);
      for (var i = 0; i < n; i++) {
        var j = i * 3, x = p0[j], y = p0[j + 1], z = p0[j + 2], kk = 1 + pulseX * kick[i] * 0.5 + (breathe ? breathe * Math.sin(time * 0.8 + d.phase[i] * TAU) : 0);
        var tX = 0, tY = 0, tZ = 0;
        if (force) {
          var dx = x * kk - hitX, dy = y * kk - hitY, dz = z * kk - hitZ, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < R * R) {
            var dd = Math.sqrt(d2) + 1e-4, q = 1 - dd / R, w = q * q * (3 - 2 * q), s = rep.tool;
            if (s === "attract" || s === "pull" || s === "gather") { tX = -dx / dd * w * push * 0.6; tY = -dy / dd * w * push * 0.6; tZ = -dz / dd * w * push * 0.6; }
            else if (s === "swirl" || s === "vortex" || s === "stir") { var cx2 = f.fy * dz - f.fz * dy, cy2 = f.fz * dx - f.fx * dz, cz2 = f.fx * dy - f.fy * dx, cl = Math.hypot(cx2, cy2, cz2) + 1e-4; tX = cx2 / cl * w * push; tY = cy2 / cl * w * push; tZ = cz2 / cl * w * push; }
            else { tX = dx / dd * w * push; tY = dy / dd * w * push; tZ = dz / dd * w * push; }
          }
        }
        off[j] += (tX - off[j]) * ease; off[j + 1] += (tY - off[j + 1]) * ease; off[j + 2] += (tZ - off[j + 2]) * ease;
        var m = Math.abs(off[j]) + Math.abs(off[j + 1]) + Math.abs(off[j + 2]); if (m > mo) mo = m;
        cur[j] = x * kk + off[j]; cur[j + 1] = y * kk + off[j + 1]; cur[j + 2] = z * kk + off[j + 2];
      }
      maxOff = mo; f.pos = cur;
    }
    function draw(dt) {
      if (!W || !H) return;
      motion(dt); basis();
      var roll = ((o.roll || 0) + (animated ? (o.rollSpeed || 0) * time : 0)) * Math.PI / 180;
      f.W = W; f.H = H; f.cx = W / 2; f.cy = H / 2; f.rollC = Math.cos(roll); f.rollS = Math.sin(roll); f.time = time;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      if (look.trails > 0.01 && history && animated) {
        var fade = 1 - look.trails * 0.96;
        if (transparent) { ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = "rgba(0,0,0," + fade + ")"; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over"; }
        else { ctx.fillStyle = "rgba(" + bg[0] + "," + bg[1] + "," + bg[2] + "," + fade + ")"; ctx.fillRect(0, 0, W, H); }
      } else if (transparent) ctx.clearRect(0, 0, W, H); else { ctx.fillStyle = "rgb(" + bg[0] + "," + bg[1] + "," + bg[2] + ")"; ctx.fillRect(0, 0, W, H); }
      ctx.globalCompositeOperation = comp; core.draw(ctx, f); ctx.globalCompositeOperation = "source-over";
      if (look.glow > 0.01 && o.glow !== false) {
        var div = 3 + look.glowRadius * 5, gw = Math.max(2, Math.floor(W / div)), gh = Math.max(2, Math.floor(H / div));
        if (glow.width !== gw || glow.height !== gh) { glow.width = gw; glow.height = gh; }
        gctx.globalCompositeOperation = "copy"; gctx.drawImage(canvas, 0, 0, gw, gh);
        ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = Math.min(1, look.glow * 0.7); ctx.drawImage(glow, 0, 0, W, H); ctx.restore();
      }
      if (look.vignette > 0.01) {
        var key = W + "x" + H;
        if (key !== vkey || !vgrad) { var r = Math.hypot(W, H) * 0.5; vgrad = ctx.createRadialGradient(W / 2, H / 2, r * 0.32, W / 2, H / 2, r * 0.98); vgrad.addColorStop(0, "rgba(0,0,0,0)"); vgrad.addColorStop(1, "rgba(0,0,0," + clamp(look.vignette, 0, 1) + ")"); vkey = key; }
        ctx.save(); ctx.globalCompositeOperation = transparent ? "destination-out" : "source-over"; ctx.fillStyle = vgrad; ctx.fillRect(0, 0, W, H); ctx.restore();
      }
      history = true;
    }
    function tick(now) {
      raf = 0; if (destroyed || !running) return;
      var ms = now - lastT, dt = Math.min(0.05, Math.max(0.001, ms / 1000)); if (!lastT) { dt = 0.016; ms = 16; } lastT = now;
      if (animated) time += dt;
      update(dt); draw(dt);
      // gentle adaptive resolution: step down only when frames stay slow, step up only after a long calm
      sinceChange += ms;
      if (ms > 250) { slow = fast = 0; } else if (ms > 24) { slow += ms; fast = 0; } else if (ms < 18) { fast += ms; slow = 0; } else { slow = fast = 0; }
      if (o.adaptive !== false && sinceChange > 1500 && slow > 1500 && scale > 0.55) { scale = Math.max(0.55, scale * 0.85); slow = 0; sinceChange = 0; resize(); }
      else if (o.adaptive !== false && sinceChange > 8000 && fast > 7000 && scale < 1) { scale = Math.min(1, scale * 1.12); fast = 0; sinceChange = 0; resize(); }
      var moving = animated || dragging || Math.abs(yawVel) > 0.02 || Math.abs(pitchVel) > 0.02 || pulseX !== 0 || maxOff > 1e-4 || ptr.on;
      if (moving) schedule(); else { running = false; lastT = 0; }
    }
    function schedule() { if (!raf && !destroyed) raf = requestAnimationFrame(tick); }
    function requestDraw() { if (destroyed) return; if (!running) { running = true; lastT = 0; } schedule(); }
    function sync() { var go = visible && !document.hidden && o.autoplayPaused !== true; if (go) requestDraw(); else { running = false; if (raf) { cancelAnimationFrame(raf); raf = 0; } lastT = 0; } }

    /* ── input ── */
    function rel(e) { var r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    function onDown(e) {
      if (!o.interaction) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
      pts[e.pointerId] = { x: e.clientX, y: e.clientY }; nPts++; var p = rel(e); ptr.x = p.x; ptr.y = p.y; ptr.on = true;
      if (nPts === 1) { dragging = o.orbit !== false; down = { t: e.timeStamp, x: e.clientX, y: e.clientY, moved: false }; canvas.style.cursor = "grabbing"; }
      else if (nPts === 2) { var a = []; for (var id in pts) a.push(pts[id]); pinch0 = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1; dragging = false; }
      requestDraw();
    }
    function onMove(e) {
      if (!o.interaction) return;
      var p = rel(e); if (e.pointerType === "mouse" || pts[e.pointerId]) { ptr.x = p.x; ptr.y = p.y; ptr.on = true; }
      var q = pts[e.pointerId]; if (!q) { requestDraw(); return; }
      var dx = e.clientX - q.x, dy = e.clientY - q.y; q.x = e.clientX; q.y = e.clientY;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
      if (nPts >= 2) { var a = []; for (var id in pts) a.push(pts[id]); var dd = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) || 1; if (zoomAllowed(true)) dist = clamp(dist * (pinch0 / dd), 0.4, 40); pinch0 = dd; }
      else if (dragging) { yaw += -dx * 0.0065; pitch = clamp(pitch + dy * 0.0065, -1.52, 1.52); yawVel = (-dx * 0.0065) / 0.016 * 0.35; pitchVel = (dy * 0.0065) / 0.016 * 0.35; }
      requestDraw();
    }
    function onUp(e) {
      if (!pts[e.pointerId]) return;
      delete pts[e.pointerId]; nPts = Math.max(0, nPts - 1);
      if (nPts === 0) { dragging = false; canvas.style.cursor = "grab"; if (e.pointerType !== "mouse") ptr.on = false; if (down && !down.moved && e.timeStamp - down.t < 350 && o.pulse && animated) pulseV += 3; down = null; }
      requestDraw();
    }
    function onLeave() { ptr.on = false; requestDraw(); }
    function zoomAllowed(touch) { return o.zoom === "always" || (touch && o.zoom !== "off") || o.zoom === "modifier"; }
    function onWheel(e) {
      if (!o.interaction || o.zoom === "off") return;
      if (o.zoom === "modifier" && !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); dist = clamp(dist * Math.exp(e.deltaY * 0.0012), 0.4, 40); requestDraw();
    }
    function onKey(e) {
      var n2 = 1.3; switch (e.key) {
        case "ArrowLeft": yawVel -= n2; break; case "ArrowRight": yawVel += n2; break; case "ArrowUp": pitchVel += n2; break; case "ArrowDown": pitchVel -= n2; break;
        case "+": case "=": dist = clamp(dist / 1.1, 0.4, 40); break; case "-": dist = clamp(dist * 1.1, 0.4, 40); break; case " ": case "Enter": if (o.pulse) pulseV += 3; break; default: return;
      }
      e.preventDefault(); requestDraw();
    }
    var ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null; if (ro) ro.observe(container); else window.addEventListener("resize", resize);
    var io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver(function (en) { visible = en[0].isIntersecting; sync(); }) : null; if (io) io.observe(container);
    document.addEventListener("visibilitychange", sync);
    if (o.interaction) {
      canvas.addEventListener("pointerdown", onDown); canvas.addEventListener("pointermove", onMove); canvas.addEventListener("pointerup", onUp); canvas.addEventListener("pointercancel", onUp);
      canvas.addEventListener("pointerleave", onLeave); canvas.addEventListener("wheel", onWheel, { passive: false }); canvas.addEventListener("keydown", onKey);
    }
    resize();

    return {
      canvas: canvas,
      play: function () { o.autoplayPaused = false; sync(); },
      pause: function () { o.autoplayPaused = true; sync(); },
      resize: resize,
      get info() { return { particles: n, width: W, height: H, resolutionScale: scale, animated: animated, running: running }; },
      destroy: function () {
        if (destroyed) return; destroyed = true; running = false; if (raf) cancelAnimationFrame(raf);
        if (ro) ro.disconnect(); else window.removeEventListener("resize", resize); if (io) io.disconnect(); document.removeEventListener("visibilitychange", sync);
        if (o.interaction) { canvas.removeEventListener("pointerdown", onDown); canvas.removeEventListener("pointermove", onMove); canvas.removeEventListener("pointerup", onUp); canvas.removeEventListener("pointercancel", onUp); canvas.removeEventListener("pointerleave", onLeave); canvas.removeEventListener("wheel", onWheel); canvas.removeEventListener("keydown", onKey); }
        core.dispose(); canvas.remove();
      },
    };
  }

  function mount() {
    var s = window.PARTICLE_CANVAS_SCENE; if (!s) return;
    var els = document.querySelectorAll("[data-particle-canvas]");
    for (var i = 0; i < els.length; i++) if (!els[i].__particleCanvas) els[i].__particleCanvas = create(els[i], s);
  }
  window.ParticleCanvas = { create: create, mount: mount, version: 1 };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})();
