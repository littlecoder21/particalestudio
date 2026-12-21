/** Small WebGL2 helpers: program compilation with readable errors, cached uniform access, render targets. */

export interface ProgramOptions {
  attribs?: Record<string, number>;
  varyings?: string[];
  name?: string;
}

function numberLines(src: string): string {
  return src.split("\n").map((l, i) => `${String(i + 1).padStart(4)}  ${l}`).join("\n");
}

function compile(gl: WebGL2RenderingContext, type: number, source: string, label: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`Could not create ${label} shader`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? "";
    gl.deleteShader(shader);
    throw new Error(`${label} shader failed to compile:\n${log}\n${numberLines(source)}`);
  }
  return shader;
}

export class Program {
  readonly program: WebGLProgram;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  constructor(private readonly gl: WebGL2RenderingContext, vs: string, fs: string, options: ProgramOptions = {}) {
    const name = options.name ?? "program";
    const v = compile(gl, gl.VERTEX_SHADER, vs, `${name} vertex`);
    const f = compile(gl, gl.FRAGMENT_SHADER, fs, `${name} fragment`);
    const program = gl.createProgram();
    if (!program) throw new Error(`Could not create ${name}`);
    gl.attachShader(program, v);
    gl.attachShader(program, f);
    for (const [attrib, location] of Object.entries(options.attribs ?? {})) gl.bindAttribLocation(program, location, attrib);
    if (options.varyings) gl.transformFeedbackVaryings(program, options.varyings, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? "";
      gl.deleteProgram(program);
      throw new Error(`${name} failed to link: ${log}`);
    }
    gl.deleteShader(v);
    gl.deleteShader(f);
    this.program = program;
  }

  use(): this { this.gl.useProgram(this.program); return this; }

  loc(name: string): WebGLUniformLocation | null {
    let l = this.locations.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(this.program, name); this.locations.set(name, l); }
    return l;
  }

  f1(name: string, a: number): void { const l = this.loc(name); if (l) this.gl.uniform1f(l, a); }
  i1(name: string, a: number): void { const l = this.loc(name); if (l) this.gl.uniform1i(l, a); }
  f2(name: string, a: number, b: number): void { const l = this.loc(name); if (l) this.gl.uniform2f(l, a, b); }
  f3(name: string, a: number, b: number, c: number): void { const l = this.loc(name); if (l) this.gl.uniform3f(l, a, b, c); }
  f4(name: string, a: number, b: number, c: number, d: number): void { const l = this.loc(name); if (l) this.gl.uniform4f(l, a, b, c, d); }
  v4(name: string, data: Float32Array): void { const l = this.loc(name); if (l) this.gl.uniform4fv(l, data); }
  v3(name: string, data: Float32Array): void { const l = this.loc(name); if (l) this.gl.uniform3fv(l, data); }
  m4(name: string, data: Float32Array): void { const l = this.loc(name); if (l) this.gl.uniformMatrix4fv(l, false, data); }

  dispose(): void { this.gl.deleteProgram(this.program); }
}

export interface Target { texture: WebGLTexture; fbo: WebGLFramebuffer; width: number; height: number }

export function createTarget(gl: WebGL2RenderingContext, width: number, height: number): Target {
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height));
  const texture = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!texture || !fbo) throw new Error("Could not create render target");
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Render target is incomplete");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { texture, fbo, width: w, height: h };
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target | null | undefined): void {
  if (!t) return;
  gl.deleteTexture(t.texture);
  gl.deleteFramebuffer(t.fbo);
}

export function bindTarget(gl: WebGL2RenderingContext, t: Target | null, width?: number, height?: number): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo : null);
  gl.viewport(0, 0, t ? t.width : width ?? 1, t ? t.height : height ?? 1);
}

export function createContext(canvas: HTMLCanvasElement | OffscreenCanvas, options: { alpha?: boolean; preserveDrawingBuffer?: boolean } = {}): WebGL2RenderingContext | null {
  const gl = (canvas as HTMLCanvasElement).getContext("webgl2", {
    alpha: options.alpha ?? true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true,
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? false, powerPreference: "high-performance",
  });
  return gl as WebGL2RenderingContext | null;
}

export function webgl2Supported(): boolean {
  try {
    if (typeof document === "undefined") return false;
    const c = document.createElement("canvas");
    return !!c.getContext("webgl2");
  } catch {
    return false;
  }
}
