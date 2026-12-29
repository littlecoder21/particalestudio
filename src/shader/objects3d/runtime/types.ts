/** The compiled form of a 3D scene: everything the plain-JS stage needs, and exactly what an export embeds. */
export type ShapeSpec = [family: string, ...args: unknown[]];

export interface RuntimeProgram {
  vs: string;
  fs: string;
  /** needs the far-side normals pass (refraction) */
  back: number;
  /** drawn additively with both sides visible */
  add: number;
  /** extra additive passes pushed outwards (flames, glow) */
  shells: number;
}

export interface RuntimeSkin {
  fs: string;
  u: Record<string, number | number[]>;
  speed: number;
  spin: number;
  rot: number;
  shift: number;
  cycle: number;
}

export interface RuntimeObject {
  id: string;
  g: number;
  m: number;
  k: number;
  tint: number[];
  p: number[];
  size: number;
  mix: number;
  scale: number;
  x: number;
  y: number;
}

export interface RuntimeScene {
  programs: RuntimeProgram[];
  shapes: ShapeSpec[];
  skins: RuntimeSkin[];
  backdrop: { fs: string; skin: number } | null;
  bg: number[];
  text: string;
  objects: RuntimeObject[];
  spin: number;
  float: number;
  collide: boolean;
  drop: boolean;
  free: boolean;
}

export type Layout = (object: RuntimeObject, index: number, count: number, time: number, aspect: number) => number[];
export type Families = Record<string, (out: number[], ...args: never[]) => void>;

export interface StageKit {
  build: Families;
  layout: Layout;
  text?: (ctx: CanvasRenderingContext2D, w: number, h: number, text: string) => void;
  onSelect?: (id: string) => void;
  onMove?: (id: string, x: number, y: number) => void;
  onError?: (message: string) => void;
}

export interface Stage {
  set: (scene: RuntimeScene) => void;
  setActive: (active: boolean) => void;
  kick: () => void;
  snapshot: () => Promise<Blob | null>;
  destroy: () => void;
}
