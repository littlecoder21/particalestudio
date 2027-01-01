/** The editable 3D scene (what the builder changes) and how it compiles to what the stage draws. */
import { hexToRgb } from "../builder";
import type { ShaderProject } from "../types";
import { cleanGeometry, shapeSpec } from "./geometry";
import { cleanLights, compileLights } from "./lights";
import { MATERIAL_MAP, MATERIALS, materialProgram, type Mapping } from "./materials";
import type { ParamValues } from "./params";
import { cleanModifiers, type Modifier } from "./modifiers";
import { cleanSurface, cleanTexture, surfaceUniforms } from "./surface";
import type { RuntimeProgram, RuntimeScene, RuntimeSkin, ShapeSpec } from "./runtime/types";
import { canFollow, cleanPose, compileTransform } from "./transform";
import { shakeGlsl } from "./shake";
import { SHAPE_MAP, SHAPES } from "./shapes";
import { buildSkin } from "./skin";

export const LAYOUTS = [
  ["free", "Free"], ["orbit", "Orbit"], ["row", "Row"], ["grid", "Grid"], ["tower", "Tower"], ["drop", "Drop"],
] as const;
export type LayoutId = (typeof LAYOUTS)[number][0];

export const BACKDROPS = [
  ["studio", "Studio"], ["text", "Headline"], ["grid", "Grid"], ["shader", "Shader"], ["solid", "Solid"], ["none", "Clear"],
] as const;
export type BackdropId = (typeof BACKDROPS)[number][0];

/** `skin` values that are not preset names. */
export const NO_SKIN = "";
export const CURRENT_SKIN = "*";

export interface ObjectItem {
  id: string;
  shape: string;
  /** geometry controls moved away from the preset */
  geo: ParamValues;
  /** applied in order on top of the geometry */
  mods: Modifier[];
  material: string;
  tint: string;
  size: number;
  params: [number, number, number, number];
  /** material controls moved away from the material's own values */
  surface: ParamValues;
  /** skin transform and grade moved away from neutral */
  tex: ParamValues;
  skin: string;
  mapping: Mapping;
  mix: number;
  skinScale: number;
  /** position in the free layout, as fractions of the stage */
  x: number;
  y: number;
  /** "" shows the shape's name */
  name: string;
  hidden: boolean;
  locked: boolean;
  /** offset, rotation, per-axis scale and pivot moved away from rest */
  pose: ParamValues;
  /** id of the object this one follows, "" for none */
  parent: string;
}

export interface ObjectScene {
  version: 1;
  objects: ObjectItem[];
  layout: LayoutId;
  backdrop: BackdropId;
  background: string;
  text: string;
  backdropSkin: string;
  spin: number;
  float: number;
  collide: boolean;
  /** lights, environment and ground moved away from the studio set-up */
  lights: ParamValues;
  /** dragging and position sliders land on a grid */
  snap: boolean;
}

export const MAX_OBJECTS = 12;

export function newId(): string {
  return `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function makeObject(shape: string, material: string, patch: Partial<ObjectItem> = {}): ObjectItem {
  const def = MATERIAL_MAP[material] ?? MATERIALS[0]!;
  return {
    id: newId(),
    shape,
    geo: {},
    mods: [],
    material: def.id,
    tint: def.tint,
    size: 1,
    params: [...def.params],
    surface: {},
    tex: {},
    skin: NO_SKIN,
    mapping: "wrap",
    mix: 0.9,
    skinScale: 1,
    x: 0.5,
    y: 0.5,
    name: "",
    hidden: false,
    locked: false,
    pose: {},
    parent: "",
    ...patch,
  };
}

/** Picking a material brings its own tint and slider values with it. */
export function applyMaterial(item: ObjectItem, material: string): ObjectItem {
  const def = MATERIAL_MAP[material] ?? MATERIALS[0]!;
  return { ...item, material: def.id, tint: def.tint, params: [...def.params], surface: {} };
}

export function defaultScene(): ObjectScene {
  return {
    version: 1,
    objects: [
      makeObject("softcube", "glass", { x: 0.26, y: 0.34, size: 1.05 }),
      makeObject("pill", "chrome", { x: 0.72, y: 0.3, size: 0.95 }),
      makeObject("triangle", "prism", { x: 0.5, y: 0.66, size: 1.1 }),
      makeObject("torusknot", "jelly", { x: 0.2, y: 0.74, size: 0.9 }),
      makeObject("sphere", "shader", { x: 0.8, y: 0.72, size: 0.85, skin: CURRENT_SKIN, mix: 1 }),
    ],
    layout: "free",
    backdrop: "text",
    background: "#07070c",
    text: "SHAPE\nTHE LIGHT",
    backdropSkin: CURRENT_SKIN,
    spin: 1,
    float: 1,
    collide: true,
    lights: {},
    snap: false,
  };
}

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[\da-f]{6}$/i.test(v);
const num = (v: unknown, fallback: number, lo: number, hi: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** Makes whatever was stored safe to use again. */
export function readScene(value: unknown): ObjectScene {
  const base = defaultScene();
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<ObjectScene>;
  if (!Array.isArray(raw.objects)) return base;
  const objects = raw.objects.slice(0, MAX_OBJECTS).flatMap((entry) => {
    if (!entry || !SHAPE_MAP[entry.shape]) return [];
    const item = makeObject(entry.shape, entry.material);
    const params = item.params.map((p, i) => num(entry.params?.[i], p, 0, 1)) as ObjectItem["params"];
    return [{
      ...item,
      geo: cleanGeometry(entry.shape, entry.geo),
      mods: cleanModifiers(entry.mods),
      surface: cleanSurface(MATERIAL_MAP[item.material]!, entry.surface),
      tex: cleanTexture(entry.tex),
      id: typeof entry.id === "string" ? entry.id : item.id,
      tint: isHex(entry.tint) ? entry.tint : item.tint,
      size: num(entry.size, 1, 0.3, 2),
      params,
      skin: typeof entry.skin === "string" ? entry.skin : NO_SKIN,
      mapping: (["wrap", "front", "reflect", "inside"] as const).find((m) => m === entry.mapping) ?? "wrap",
      mix: num(entry.mix, 0.9, 0, 1),
      skinScale: num(entry.skinScale, 1, 0.2, 3),
      x: num(entry.x, 0.5, 0, 1),
      y: num(entry.y, 0.5, 0, 1),
      name: typeof entry.name === "string" ? entry.name.slice(0, 40) : "",
      hidden: entry.hidden === true,
      locked: entry.locked === true,
      pose: cleanPose(entry.pose),
      parent: typeof entry.parent === "string" ? entry.parent : "",
    }];
  });
  /* drop links to objects that are not there, and any that go round in a circle */
  for (const item of objects) {
    if (item.parent && (!objects.some((o) => o.id === item.parent) || !canFollow(objects, item.id, item.parent))) item.parent = "";
  }
  return {
    version: 1,
    objects,
    layout: LAYOUTS.find(([id]) => id === raw.layout)?.[0] ?? base.layout,
    backdrop: BACKDROPS.find(([id]) => id === raw.backdrop)?.[0] ?? base.backdrop,
    background: isHex(raw.background) ? raw.background : base.background,
    text: typeof raw.text === "string" ? raw.text.slice(0, 80) : base.text,
    backdropSkin: typeof raw.backdropSkin === "string" ? raw.backdropSkin : base.backdropSkin,
    spin: num(raw.spin, 1, 0, 3),
    float: num(raw.float, 1, 0, 3),
    collide: raw.collide !== false,
    lights: cleanLights(raw.lights),
    snap: raw.snap === true,
  };
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]!;

/** A fresh mix of shapes and materials, keeping the count and each object's skin. */
export function shuffleScene(scene: ObjectScene): ObjectScene {
  return { ...scene, objects: scene.objects.map((item) => (item.locked ? item : applyMaterial({ ...item, shape: pick(SHAPES).id, geo: {}, mods: [] }, pick(MATERIALS).id))) };
}

/* ───────────── compile ───────────── */

/* each body returns the backdrop's colour before any floor or headline */
const BACKDROP_BODY: Record<Exclude<BackdropId, "none">, string> = {
  studio: `
  vec2 p = vUv - .5; p.x *= uRes.x / uRes.y;
  vec3 c = bg();
  c += vec3(.20, .16, .42) * smoothstep(.75, 0.0, length(p - vec2(-.35 + sin(uTime * .17) * .1, .28)));
  c += vec3(.06, .22, .30) * smoothstep(.65, 0.0, length(p - vec2(.42, -.26 + cos(uTime * .13) * .1)));
  c += .22 * smoothstep(.012, 0.0, abs(p.y + p.x * .35 - .18 - sin(uTime * .11) * .05)) * smoothstep(.8, 0.0, length(p));
  o = vec4(floored(c), 1.0);`,
  text: `
  vec2 p = vUv - .5; p.x *= uRes.x / uRes.y;
  vec3 c = floored(bg() + vec3(.10, .08, .22) * smoothstep(.9, 0.0, length(p)));
  vec4 t = texture(uText, vUv);
  o = vec4(mix(c, t.rgb, t.a), 1.0);`,
  grid: `
  vec2 p = (vUv - .5) * uRes / min(uRes.x, uRes.y);
  vec2 g = abs(fract(p * 9.0 + vec2(0.0, uTime * .06)) - .5);
  float line = smoothstep(.46, .5, max(g.x, g.y));
  o = vec4(floored(bg() + vec3(.32, .36, .55) * line * smoothstep(1.1, .1, length(p))), 1.0);`,
  shader: `
  vec3 c = texture(uSkin, (vUv - .5) * uRes / max(uRes.x, uRes.y) + .5).rgb;
  o = vec4(floored(c), 1.0);`,
  solid: `
  o = vec4(floored(bg()), 1.0);`,
};

/* the floor is drawn into the backdrop: a camera ray per pixel, and a soft disc of shade under every object */
const BACKDROP_HEAD = `
vec3 bg(){
#ifdef GRADIENT
  return mix(uBg, uBg2, smoothstep(0.0, 1.0, vUv.y));
#else
  return uBg;
#endif
}
vec3 floored(vec3 c){
#ifdef GROUND
  vec3 ray = vec3((vUv - .5) * vec2(uView * uRes.x / uRes.y, uView), -10.0);
  if (ray.y > -.02) return c;
  float t = uFloor.x / ray.y;
  vec2 hit = vec2(t * ray.x, 10.0 + t * ray.z);
  float clear = 1.0;
  for (int i = 0; i < 12; i++){
    vec4 s = uShadow[i];
    float d = length(hit - s.xy);
    clear *= 1.0 - s.w * (1.0 - smoothstep(s.z * (1.0 - .85 * uFloor.y), s.z * (1.0 + 1.1 * uFloor.y) + .01, d));
  }
  float near = smoothstep(-30.0, 1.0, hit.y);
  vec3 ground = uFloorColor * (.75 + .5 * near) * mix(.12, 1.0, clear);
  return mix(c, ground, near);
#else
  return c;
#endif
}`;

const backdropCache = new Map<string, string>();

function backdropSource(id: Exclude<BackdropId, "none">, gradient: boolean, ground: boolean): string {
  const key = `${id}:${gradient ? 1 : 0}${ground ? 1 : 0}`;
  let fs = backdropCache.get(key);
  if (!fs) {
    fs = shakeGlsl(`#version 300 es
${gradient ? "#define GRADIENT" : ""}
${ground ? "#define GROUND" : ""}
precision highp float;
uniform vec3 uBg; uniform vec3 uBg2; uniform vec2 uRes; uniform float uTime; uniform sampler2D uSkin; uniform sampler2D uText;
uniform float uView; uniform vec2 uFloor; uniform vec3 uFloorColor; uniform vec4 uShadow[12];
in vec2 vUv;
out vec4 o;
${BACKDROP_HEAD}
void main(){${BACKDROP_BODY[id]}
}`);
    backdropCache.set(key, fs);
  }
  return fs;
}

/** `resolve` turns a skin name into its shader project (null when it no longer exists). */
export function buildRuntimeScene(scene: ObjectScene, resolve: (skin: string) => ShaderProject | null): RuntimeScene {
  const programs: RuntimeProgram[] = [];
  const shapes: ShapeSpec[] = [];
  const skins: RuntimeSkin[] = [];
  const indexOf = <T,>(list: T[], value: T): number => {
    const at = list.indexOf(value);
    return at >= 0 ? at : list.push(value) - 1;
  };
  const skinIndex = (name: string): number => {
    const project = name === NO_SKIN ? null : resolve(name);
    return project ? indexOf(skins, buildSkin(project)) : -1;
  };

  const lights = compileLights(scene.lights);
  const shown = scene.objects.filter((item) => !item.hidden);
  const objects = shown.map((item) => {
    const def = MATERIAL_MAP[item.material] ?? MATERIALS[0]!;
    const k = skinIndex(item.skin);
    /* holograms are pure light: there is nothing to reflect or see into */
    const mapping: Mapping = def.kind === "hologram" && (item.mapping === "reflect" || item.mapping === "inside") ? "wrap" : item.mapping;
    const fx = surfaceUniforms(def, item.surface, k < 0 ? null : item.tex);
    return {
      id: item.id,
      g: indexOf(shapes, shapeSpec(item.shape, item.geo, item.mods)),
      m: indexOf(programs, materialProgram(def.kind, k < 0 ? null : mapping, fx !== null, lights.light !== null)),
      ...(fx ? { fx } : {}),
      k,
      tint: hexToRgb(item.tint).map((v) => Math.round(v * 1000) / 1000),
      p: [...item.params],
      size: item.size,
      mix: item.mix,
      scale: item.skinScale,
      x: item.x,
      y: item.y,
      ...transformOf(item),
      ...(item.locked ? { lock: 1 } : {}),
    };
  });

  function transformOf(item: ObjectItem) {
    const parent = item.parent && canFollow(scene.objects, item.id, item.parent) ? shown.findIndex((o) => o.id === item.parent) : -1;
    const t = compileTransform(item.pose, parent);
    return t ? { t } : {};
  }

  let backdrop: RuntimeScene["backdrop"] = null;
  if (scene.backdrop !== "none") {
    const skin = scene.backdrop === "shader" ? skinIndex(scene.backdropSkin) : -1;
    const id = scene.backdrop === "shader" && skin < 0 ? "studio" : scene.backdrop;
    backdrop = { fs: backdropSource(id, lights.gradient !== null, lights.ground !== null), skin };
  }

  return {
    programs,
    shapes,
    skins,
    backdrop,
    bg: hexToRgb(scene.background).map((v) => Math.round(v * 1000) / 1000),
    text: scene.backdrop === "text" ? scene.text : "",
    objects,
    spin: scene.spin,
    float: scene.float,
    collide: scene.collide,
    drop: scene.layout === "drop",
    free: scene.layout === "free",
    ...(lights.light ? { light: lights.light } : {}),
    ...(lights.gradient && backdrop ? { bg2: lights.gradient } : {}),
    ...(lights.ground && backdrop ? { ground: lights.ground } : {}),
  };
}
