/**
 * Canvas 2D engine: a lightweight mathematical 3D particle renderer that plugs into the studio's existing
 * `Renderer` interface. It draws the SAME simulation arrays, camera, palette, look and appearance settings as the
 * WebGL renderer, so switching engines never changes the project, only how it is rasterised.
 *
 * The projection / shading / drawing itself lives in ./lite2dCore.js, which the lightweight website export inlines,
 * so the studio preview and the exported component are the same code.
 */
import type { Renderer, RenderInput, RendererInfo } from "../renderer";
import { paletteBytes, parseColor } from "../palette";
import { createLightBeamFrame, sampleLightBeams, updateLightBeamFrame, type LightBeamSample } from "../lightBeams";
import { AppearanceUniforms } from "../appearance/uniforms";
import type { PaletteStop } from "../types";
import { createCanvasCore, type CanvasFrame, type CanvasCore, type SpriteKind } from "./lite2dCore.js";
import { effectiveDpr, type RenderQuality } from "./quality";
import { appearanceFrameParams, computeAppearanceArrays, ensureAppearanceArrays, makeAppearanceArrays, profileSprite, type AppearanceArrays } from "./appearanceCpu";
import { DEFAULT_CANVAS, type CanvasEngineSettings } from "./settings";

const DEG = Math.PI / 180;
const hash = (p: number) => { const s = Math.sin(p * 127.1) * 43758.5453; return s - Math.floor(s); };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const DEFAULT_QUALITY: Pick<RenderQuality, "dprCap" | "resolutionScale" | "bloomLevel" | "detail"> = { dprCap: 2, resolutionScale: 1, bloomLevel: 1, detail: 2 };

function emptyFrame(): CanvasFrame {
  const z = new Float32Array(0);
  return {
    n: 0, pos: z, nrm: z, t: z, size: z, alpha: z, phase: z, layer: new Uint8Array(0), W: 1, H: 1, cx: 0, cy: 0,
    ex: 0, ey: 0, ez: 0, rx: 1, ry: 0, rz: 0, ux: 0, uy: 1, uz: 0, fx: 0, fy: 0, fz: -1, ortho: false, near: 0.05, ps: 1, rollC: 1, rollS: 0, focus: 3, range: 1,
    baseSize: 0.0075, sizeVar: 0.35, sizeAtt: true, opacity: 0.85, norm: 1, colScale: 1, edge: 0, depthFade: 0, depthColor: 0, velColor: 0, lighting: 0, lx: 0, ly: 0, lz: 1,
    softness: 0.8, spriteKind: "soft", layerSize: new Float32Array(4).fill(1), layerOpacity: new Float32Array(4).fill(1), lut: new Uint8Array(256 * 16), lutId: 0, slices: 1,
  };
}

export class CanvasParticleRenderer implements Renderer {
  info: RendererInfo = { kind: "canvas2d", gpu: "Canvas 2D engine", hdr: false, maxPoint: 120 };
  renderMs = 0;
  /** Same field as GLRenderer's optional timer-query result; a 2D context has none. */
  gpuMs = 0;
  /** Particles actually drawn last frame (after culling) and the number of context state groups. */
  lastDrawn = 0; lastGroups = 0;
  settings: CanvasEngineSettings = { ...DEFAULT_CANVAS };
  private ctx: CanvasRenderingContext2D;
  private core: CanvasCore = createCanvasCore();
  private f: CanvasFrame = emptyFrame();
  private w = 1; private h = 1; private cssW = 0; private cssH = 0; private deviceDpr = 1;
  private quality: Pick<RenderQuality, "dprCap" | "resolutionScale" | "bloomLevel" | "detail"> = DEFAULT_QUALITY;
  private hasHistory = false;
  private pal: (PaletteStop[] | undefined)[] = []; private lut: Uint8Array = new Uint8Array(256 * 16); private lutId = 0;
  private appearance = new AppearanceUniforms(); private apSrc: unknown = null; private apKey = "";
  private apArr: AppearanceArrays = makeAppearanceArrays();
  private beamFrame = createLightBeamFrame();
  private beamSample: LightBeamSample = { intensity: 0, colorPosition: 0, directionX: 0, directionY: 0, directionZ: 1, speed: 0 };
  private cur: RenderInput | null = null;
  private glow: HTMLCanvasElement; private glowCtx: CanvasRenderingContext2D;
  private vignette: CanvasGradient | null = null; private vignetteKey = "";

  constructor(readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true }) as CanvasRenderingContext2D | null;
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    this.ctx = ctx;
    this.glow = document.createElement("canvas");
    const g = this.glow.getContext("2d");
    if (!g) throw new Error("Canvas 2D is unavailable");
    this.glowCtx = g;
  }

  setSettings(s: CanvasEngineSettings) { this.settings = s; if (this.cssW) this.resize(this.cssW, this.cssH, this.deviceDpr); }
  applyQuality(q: RenderQuality) { this.quality = q; if (this.cssW) this.resize(this.cssW, this.cssH, this.deviceDpr); }

  resize(cssW: number, cssH: number, dpr: number) {
    this.cssW = cssW; this.cssH = cssH; this.deviceDpr = dpr || 1;
    const cap = this.settings.dprCap > 0 ? { ...this.quality, dprCap: this.settings.dprCap } : this.quality;
    const k = effectiveDpr(this.deviceDpr, cap);
    const w = Math.max(2, Math.floor(cssW * k)), h = Math.max(2, Math.floor(cssH * k));
    if (w === this.w && h === this.h && this.canvas.width === w) return;
    this.canvas.width = w; this.canvas.height = h; this.w = w; this.h = h; this.hasHistory = false; this.vignetteKey = "";
  }

  private spriteKind(look: RenderInput["look"], profile: number): SpriteKind {
    const choice = this.settings.sprite;
    if (choice === "square") return "square";
    if (choice === "disc") return "hard";
    if (choice === "soft") return "soft";
    return profileSprite(profile) ?? look.shape;
  }

  render(inp: RenderInput, transparent = false) {
    const t0 = performance.now(), look = inp.look, cam = inp.camera, W = this.w, H = this.h, ctx = this.ctx;
    this.cur = inp;
    const settings = this.settings, q = this.quality;
    let n = inp.n; if (settings.maxDrawn > 0) n = Math.min(n, settings.maxDrawn);

    cam.updateMatrices(W / H);
    // palette lookup: re-bake only when a palette array changes identity (projects are immutable, so that is a change)
    const p0 = inp.layers[0]?.palette ?? look.palette, p1 = inp.layers[1]?.palette ?? look.palette, p2 = inp.layers[2]?.palette ?? look.palette, p3 = inp.layers[3]?.palette ?? look.palette;
    if (p0 !== this.pal[0] || p1 !== this.pal[1] || p2 !== this.pal[2] || p3 !== this.pal[3]) { this.pal = [p0, p1, p2, p3]; this.lut = paletteBytes([p0, p1, p2, p3]); this.lutId++; }

    // appearance subset (read from the same packed uniforms the shader uses)
    const ap = this.appearance.update(look.appearance), apP = appearanceFrameParams(ap), apOn = apP.on;
    if (apOn && (this.apSrc !== look.appearance || this.apKey !== `${inp.attrVersion}|${n}`)) {
      this.apArr = ensureAppearanceArrays(this.apArr, n); computeAppearanceArrays(inp.phase, n, ap, this.apArr);
      this.apSrc = look.appearance; this.apKey = `${inp.attrVersion}|${n}`;
    } else if (!apOn) this.apSrc = null;

    const f = this.f, eye = cam.eye(), fw = cam.forward(), rt = cam.right(), up = cam.up();
    const az = look.lightAzimuth * DEG, el = look.lightElevation * DEG, roll = (settings.roll + settings.rollSpeed * inp.time) * DEG;
    const blend = look.blend, additive = blend === "additive";
    const slicesWanted = settings.depthSort === "off" ? 1 : settings.depthSort === "on" ? (q.detail >= 2 ? 8 : 4) : blend === "alpha" ? (q.detail >= 2 ? 8 : 4) : 1;
    f.n = n; f.pos = inp.pos; f.nrm = inp.nrm; f.t = inp.t; f.size = inp.size; f.alpha = inp.alpha; f.phase = inp.phase; f.layer = inp.layer; f.vel = inp.vel;
    f.W = W; f.H = H; f.cx = W / 2; f.cy = H / 2;
    f.ex = eye[0]; f.ey = eye[1]; f.ez = eye[2]; f.rx = rt[0]; f.ry = rt[1]; f.rz = rt[2]; f.ux = up[0]; f.uy = up[1]; f.uz = up[2]; f.fx = fw[0]; f.fy = fw[1]; f.fz = fw[2];
    f.ortho = cam.ortho; f.near = Math.max(0.001, cam.near); f.ps = cam.pixelScale(H); f.rollC = Math.cos(roll); f.rollS = Math.sin(roll);
    f.focus = inp.focus; f.range = Math.max(0.1, inp.range);
    f.baseSize = look.size; f.sizeVar = apOn ? apP.sizeVar : look.sizeVariation; f.sizeAtt = look.sizeAttenuation; f.opacity = look.opacity;
    f.norm = look.autoNormalize ? Math.min(3, Math.max(0.35, Math.sqrt(80000 / Math.max(1, inp.n)))) : 1;
    f.colScale = clamp(look.emission * look.exposure, 0.3, 3);
    f.edge = look.edgeBrightness; f.depthFade = look.depthFade; f.depthColor = look.depthColor; f.velColor = look.velocityColor;
    f.lighting = look.lighting; f.lx = Math.cos(el) * Math.sin(az); f.ly = Math.sin(el); f.lz = Math.cos(el) * Math.cos(az);
    f.softness = Math.round(look.softness * 10) / 10; f.spriteKind = this.spriteKind(look, apOn ? apP.profile : 0);
    for (let i = 0; i < 4; i++) { (f.layerSize as Float32Array)[i] = inp.layers[i]?.sizeMul ?? 1; (f.layerOpacity as Float32Array)[i] = inp.layers[i]?.opacityMul ?? 1; }
    f.lut = this.lut; f.lutId = this.lutId; f.slices = slicesWanted; f.time = inp.time;
    if (apOn) {
      f.seed = apP.seed; f.micro = apP.micro; f.apSize = this.apArr.size; f.apAlpha = this.apArr.alpha;
      f.halo = q.detail >= 1 ? this.apArr.halo : null; f.haloSize = apP.haloSize; f.haloAmount = apP.haloAmount;
      f.depthCue = apP.depthCue; f.glint = apP.glint; f.flicker = apP.flicker; f.pulse = apP.pulse;
    } else { f.seed = 0; f.micro = 1; f.apSize = null; f.apAlpha = null; f.halo = null; f.depthCue = null; f.glint = f.flicker = f.pulse = 0; }
    updateLightBeamFrame(inp.beams, inp.time, this.beamFrame);
    f.beamFn = this.beamFrame.count ? this.beam : null;

    // background, trails
    const transp = transparent || look.transparent, bg = parseColor(look.background);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    if (look.trails > 0.01 && this.hasHistory) {
      const fade = 1 - look.trails * 0.96;
      if (transp) { ctx.globalCompositeOperation = "destination-out"; ctx.fillStyle = `rgba(0,0,0,${fade})`; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = "source-over"; }
      else { ctx.fillStyle = `rgba(${bg[0]},${bg[1]},${bg[2]},${fade})`; ctx.fillRect(0, 0, W, H); }
    } else if (transp) ctx.clearRect(0, 0, W, H);
    else { ctx.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`; ctx.fillRect(0, 0, W, H); }

    ctx.globalCompositeOperation = additive ? "lighter" : blend === "screen" ? "screen" : "source-over";
    const st = this.core.draw(ctx, f);
    this.lastDrawn = st.drawn; this.lastGroups = st.groups;
    ctx.globalCompositeOperation = "source-over";

    // cheap glow: the frame, shrunk and added back (one extra pass at tier 'bloom 1', two at 'bloom 2')
    if (look.glow > 0.01 && q.bloomLevel > 0) {
      const div = 3 + look.glowRadius * 5, gw = Math.max(2, Math.floor(W / div)), gh = Math.max(2, Math.floor(H / div));
      if (this.glow.width !== gw || this.glow.height !== gh) { this.glow.width = gw; this.glow.height = gh; }
      this.glowCtx.globalCompositeOperation = "copy"; this.glowCtx.drawImage(this.canvas, 0, 0, gw, gh);
      ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.imageSmoothingEnabled = true;
      ctx.globalAlpha = Math.min(1, look.glow * (q.bloomLevel > 1 ? 0.55 : 0.7)); ctx.drawImage(this.glow, 0, 0, W, H);
      if (q.bloomLevel > 1) { ctx.globalAlpha = Math.min(1, look.glow * 0.35); ctx.drawImage(this.glow, -W * 0.01, -H * 0.01, W * 1.02, H * 1.02); }
      ctx.restore();
    }
    // vignette
    if (look.vignette > 0.01) {
      const key = `${W}x${H}x${look.vignette.toFixed(2)}`;
      if (key !== this.vignetteKey || !this.vignette) {
        const r = Math.hypot(W, H) * 0.5, gr = ctx.createRadialGradient(W / 2, H / 2, r * 0.32, W / 2, H / 2, r * 0.98);
        gr.addColorStop(0, "rgba(0,0,0,0)"); gr.addColorStop(1, `rgba(0,0,0,${clamp(look.vignette, 0, 1)})`); this.vignette = gr; this.vignetteKey = key;
      }
      ctx.save(); ctx.globalCompositeOperation = transp ? "destination-out" : "source-over"; ctx.fillStyle = this.vignette!; ctx.fillRect(0, 0, W, H); ctx.restore();
    }
    this.hasHistory = true;
    this.renderMs = this.renderMs * 0.9 + (performance.now() - t0) * 0.1;
  }

  /** Light-beam reflection for one particle (the maths the WebGL vertex stage runs). */
  private beam = (i: number, x: number, y: number, z: number, out: { k: number; t: number }) => {
    const inp = this.cur!; sampleLightBeams(this.beamFrame, x, y, z, inp.time, this.beamSample);
    const s = this.beamSample, ill = s.intensity;
    if (ill < 0.0001) { out.k = 0; return; }
    const o = i * 3, nl = Math.hypot(inp.nrm[o], inp.nrm[o + 1], inp.nrm[o + 2]);
    const facing = nl > 1e-4 ? 0.3 + 0.7 * Math.max(0, -(inp.nrm[o] * s.directionX + inp.nrm[o + 1] * s.directionY + inp.nrm[o + 2] * s.directionZ) / nl) : 0.25 + 0.75 * hash(inp.phase[i] * 113.1);
    const glint = Math.pow(Math.max(0, Math.sin(inp.time * (0.6 + s.speed) + inp.phase[i] * 6.2831853)), 8);
    out.k = Math.min(2.5, ill) * facing * (0.82 + 0.18 * glint); out.t = s.colorPosition;
  };

  snapshot(inp: RenderInput, w: number, h: number, transparent: boolean): Promise<Blob | null> {
    const ow = this.w, oh = this.h;
    this.canvas.width = w; this.canvas.height = h; this.w = w; this.h = h; this.hasHistory = false; this.vignetteKey = "";
    this.render(inp, transparent);
    return new Promise((res) => this.canvas.toBlob((b) => { this.canvas.width = ow; this.canvas.height = oh; this.w = ow; this.h = oh; this.hasHistory = false; this.vignetteKey = ""; res(b); }, "image/png"));
  }

  dispose() { this.core.dispose(); this.cur = null; this.glow.width = this.glow.height = 0; }
}
