/** The 3D scene as something the shared Export menu can export. */
import type { ExportSource } from "../exportSource";
import type { ShaderPreset, ShaderProject } from "../types";
import { buildObjectPackage, headlineOf, SCENE_NAME } from "./exportScene";
import type { ObjectStageHandle } from "./ObjectStage";
import type { ObjectScene } from "./scene";
import { sceneFileJson } from "./sceneFile";

export function objectExportSource(
  scene: ObjectScene,
  resolve: (skin: string) => ShaderProject | null,
  current: ShaderProject,
  custom: ShaderPreset[],
  stage: () => ObjectStageHandle | null,
): ExportSource {
  const json = (): string => sceneFileJson(scene, current, custom);
  const count = scene.objects.length;
  return {
    kind: "object",
    name: SCENE_NAME,
    title: `${SCENE_NAME} · ${count} object${count === 1 ? "" : "s"}`,
    drawnText: headlineOf(scene),
    build: (settings) => buildObjectPackage(scene, resolve, settings, json),
    canvas: () => stage()?.canvas() ?? null,
    snapshot: (width, height, type) => stage()?.snapshot(width, height, type) ?? Promise.resolve(null),
    lock: (recording) => stage()?.lock(recording),
    projectJson: json,
    videoNote: scene.backdrop === "none" ? "This scene has a clear backdrop. Video has no transparency, so clear areas record as black." : undefined,
  };
}
