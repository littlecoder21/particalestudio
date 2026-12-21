/**
 * Post-processing: trails (accumulation), blur, bloom, haze, scattering, vignette, grain and the final composite with the
 * background. Every pass is a fullscreen triangle; targets are created lazily and only the effects that are on cost anything.
 */
import { BLUR_FS, BRIGHT_FS, COMPOSITE_FS, COPY_FS, FULLSCREEN_VS, TRAIL_FS } from "./shaders";
import { Program, bindTarget, createTarget, deleteTarget } from "./GLUtil";
import type { Target } from "./GLUtil";

export interface PostParams {
  /** false = skip every effect (still composites the background). */
  enabled: boolean;
  transparent: boolean;
  bg: [number, number, number];
  bg2: [number, number, number];
  gradient: boolean;
  bloom: number; bloomThreshold: number; bloomRadius: number;
  blur: number; haze: number; hazeColor: [number, number, number];
  vignette: number; grain: number; scattering: number; trails: number;
  rayColor: [number, number, number];
  lightUv: [number, number];
  time: number;
  aspect: number;
}

export class PostFx {
  private readonly vao: WebGLVertexArrayObject;
  private readonly copy: Program;
  private readonly trail: Program;
  private readonly bright: Program;
  private readonly blur: Program;
  private readonly composite: Program;
  private scene: Target | null = null;
  private trails: [Target | null, Target | null] = [null, null];
  private trailIndex = 0;
  private trailLive = false;
  private soft: Target[] = [];
  private bloom: Target[] = [];
  private black: WebGLTexture;
  outW = 1; outH = 1;

  constructor(private readonly gl: WebGL2RenderingContext) {
    const vao = gl.createVertexArray();
    const black = gl.createTexture();
    if (!vao || !black) throw new Error("Could not allocate post-processing resources");
    this.vao = vao;
    this.black = black;
    gl.bindTexture(gl.TEXTURE_2D, black);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.copy = new Program(gl, FULLSCREEN_VS, COPY_FS, { name: "copy" });
    this.trail = new Program(gl, FULLSCREEN_VS, TRAIL_FS, { name: "trail" });
    this.bright = new Program(gl, FULLSCREEN_VS, BRIGHT_FS, { name: "bright" });
    this.blur = new Program(gl, FULLSCREEN_VS, BLUR_FS, { name: "blur" });
    this.composite = new Program(gl, FULLSCREEN_VS, COMPOSITE_FS, { name: "composite" });
  }

  /** (Re)allocates targets for a scene of `sw × sh` pixels presented in an `ow × oh` canvas. */
  resize(sw: number, sh: number, ow: number, oh: number): void {
    this.outW = ow; this.outH = oh;
    if (this.scene && this.scene.width === sw && this.scene.height === sh) return;
    const gl = this.gl;
    deleteTarget(gl, this.scene);
    for (const t of this.trails) deleteTarget(gl, t);
    for (const t of this.soft) deleteTarget(gl, t);
    for (const t of this.bloom) deleteTarget(gl, t);
    this.scene = createTarget(gl, sw, sh);
    this.trails = [null, null];
    this.trailLive = false;
    this.soft = [];
    this.bloom = [];
  }

  get sceneTarget(): Target {
    if (!this.scene) throw new Error("PostFx.resize must be called first");
    return this.scene;
  }

  beginScene(): void {
    const gl = this.gl;
    bindTarget(gl, this.sceneTarget);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private pass(program: Program, target: Target | null, textures: (WebGLTexture | null)[]): void {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    bindTarget(gl, target, this.outW, this.outH);
    program.use();
    textures.forEach((tex, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex ?? this.black);
    });
    gl.disable(gl.BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private chain(list: Target[], w: number, h: number, src: WebGLTexture, first: Program | null, radius: number, threshold = 0): void {
    const gl = this.gl;
    if (list.length === 0) {
      const hw = Math.max(2, Math.floor(w / 2)), hh = Math.max(2, Math.floor(h / 2));
      const qw = Math.max(2, Math.floor(w / 4)), qh = Math.max(2, Math.floor(h / 4));
      list.push(createTarget(gl, hw, hh), createTarget(gl, hw, hh), createTarget(gl, qw, qh), createTarget(gl, qw, qh));
    }
    const [h1, h2, q1, q2] = list;
    if (first === this.bright) { this.bright.use(); this.bright.f1("uThreshold", threshold); this.bright.i1("uTex", 0); this.pass(this.bright, h1, [src]); }
    else { this.copy.use(); this.copy.i1("uTex", 0); this.pass(this.copy, h1, [src]); }
    this.blur.use(); this.blur.i1("uTex", 0);
    this.blur.f2("uDir", (radius / h1.width) * 1.0, 0); this.pass(this.blur, h2, [h1.texture]);
    this.blur.f2("uDir", 0, (radius / h1.height) * 1.0); this.pass(this.blur, h1, [h2.texture]);
    this.copy.use(); this.copy.i1("uTex", 0); this.pass(this.copy, q1, [h1.texture]);
    this.blur.use();
    this.blur.f2("uDir", (radius * 1.6) / q1.width, 0); this.pass(this.blur, q2, [q1.texture]);
    this.blur.f2("uDir", 0, (radius * 1.6) / q1.height); this.pass(this.blur, q1, [q2.texture]);
  }

  /** Runs the effect chain on the finished scene and presents it to the default framebuffer. */
  finish(p: PostParams): void {
    const gl = this.gl;
    const scene = this.sceneTarget;
    let src = scene.texture;
    const fx = p.enabled;

    if (fx && p.trails > 0.001) {
      if (!this.trails[0]) { this.trails = [createTarget(gl, scene.width, scene.height), createTarget(gl, scene.width, scene.height)]; this.trailLive = false; }
      const prev = this.trails[this.trailIndex]!, next = this.trails[1 - this.trailIndex]!;
      if (!this.trailLive) { bindTarget(gl, prev); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); this.trailLive = true; }
      this.trail.use(); this.trail.i1("uScene", 0); this.trail.i1("uPrev", 1); this.trail.f1("uFade", Math.min(0.985, p.trails));
      this.pass(this.trail, next, [scene.texture, prev.texture]);
      this.trailIndex = 1 - this.trailIndex;
      src = next.texture;
    } else {
      this.trailLive = false;
    }

    const needSoft = fx && (p.blur > 0.001 || p.haze > 0.001 || p.scattering > 0.001);
    const needBloom = fx && p.bloom > 0.001;
    if (needSoft) this.chain(this.soft, scene.width, scene.height, src, null, 1.0 + p.blur * 3.0);
    if (needBloom) this.chain(this.bloom, scene.width, scene.height, src, this.bright, 0.8 * p.bloomRadius, p.bloomThreshold);

    const c = this.composite;
    c.use();
    ["uScene", "uBloom", "uBloomWide", "uSoft", "uSoftWide"].forEach((n, i) => c.i1(n, i));
    c.f4("uBg", p.bg[0], p.bg[1], p.bg[2], p.transparent ? 0 : 1);
    c.f4("uBg2", p.bg2[0], p.bg2[1], p.bg2[2], p.gradient && !p.transparent ? 1 : 0);
    c.f4("uFx0", fx ? p.bloom : 0, fx ? p.blur : 0, fx ? p.haze : 0, fx ? p.vignette : 0);
    c.f4("uFx1", fx ? p.grain : 0, fx ? p.scattering : 0, p.time % 100, p.aspect);
    c.f3("uHazeColor", p.hazeColor[0], p.hazeColor[1], p.hazeColor[2]);
    c.f3("uRayColor", p.rayColor[0], p.rayColor[1], p.rayColor[2]);
    c.f2("uLightUv", p.lightUv[0], p.lightUv[1]);
    this.pass(c, null, [
      src,
      needBloom ? this.bloom[0].texture : null,
      needBloom ? this.bloom[2].texture : null,
      needSoft ? this.soft[0].texture : null,
      needSoft ? this.soft[2].texture : null,
    ]);
  }

  /** Bind before drawing the scene's particles. */
  bindVao(): void { this.gl.bindVertexArray(this.vao); }

  dispose(): void {
    const gl = this.gl;
    deleteTarget(gl, this.scene);
    for (const t of [...this.trails, ...this.soft, ...this.bloom]) deleteTarget(gl, t);
    gl.deleteTexture(this.black);
    gl.deleteVertexArray(this.vao);
    for (const p of [this.copy, this.trail, this.bright, this.blur, this.composite]) p.dispose();
  }
}
