/**
 * The 3D scene as a saved file: the scene itself, plus the shaders its objects wear that are not built in,
 * so it opens the same way on another device.
 */
import { normalizeProject } from "../project";
import type { ShaderPreset, ShaderProject } from "../types";
import { CURRENT_SKIN, readScene, type ObjectScene } from "./scene";

const APP = "particle-studio-3d";

export interface SceneFile {
  scene: ObjectScene;
  /** the Shader Studio project worn by objects set to "current shader" */
  shader: ShaderProject | null;
  /** "My presets" entries the objects wear */
  presets: ShaderPreset[];
}

export function sceneFileJson(scene: ObjectScene, current: ShaderProject, custom: ShaderPreset[]): string {
  const worn = new Set(scene.objects.map((o) => o.skin));
  if (scene.backdrop === "shader") worn.add(scene.backdropSkin);
  const file = {
    app: APP,
    version: 1,
    scene,
    shader: worn.has(CURRENT_SKIN) ? current : null,
    presets: custom.filter((p) => worn.has(p.name)),
  };
  return JSON.stringify(file, null, 2);
}

/** null when the file is not a 3D scene (it may be a shader project). Throws when it is broken. */
export function readSceneFile(text: string): SceneFile | null {
  const data = JSON.parse(text) as { app?: unknown; scene?: { objects?: unknown }; shader?: unknown; presets?: unknown } | null;
  if (!data || data.app !== APP) return null;
  if (!Array.isArray(data.scene?.objects)) throw new Error("The scene file has no objects.");
  const presets = (Array.isArray(data.presets) ? (data.presets as Array<Partial<ShaderPreset> | null>) : []).flatMap((entry) => {
    const name = typeof entry?.name === "string" ? entry.name.trim().slice(0, 60) : "";
    if (!name) return [];
    return [{ name, tag: typeof entry?.tag === "string" ? entry.tag.slice(0, 80) : "My shader", project: normalizeProject(entry?.project) }];
  });
  return { scene: readScene(data.scene), shader: data.shader ? normalizeProject(data.shader) : null, presets };
}
