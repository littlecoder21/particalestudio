/**
 * Export payloads: turning a project into the smallest project that still reproduces the picture, and wrapping it with the
 * player runtime into a standalone page, a script, or a zip. Pure string work (no DOM), so it is unit-tested in Node.
 *
 * Exports never contain particle arrays. They carry the project JSON (settings + the analysis-resolution source images) and the
 * player re-samples it with the same deterministic algorithms the editor uses, which keeps files small (a 500 000-particle
 * piece is a few hundred kB instead of tens of MB) and guarantees the result matches the editor.
 */
import { EMITTER_MIN_COUNT } from "../core/emitter";
import { normalizeProject } from "../core/project";
import type { ImageProject, QualityPreset } from "../core/types";
import { applyQuality } from "../rendering/quality";
import { pruneAssets } from "../state/operations";

export interface ExportOptions {
  title: string;
  /** Multiplies every layer's particle count (0.1–1), for lighter pages. */
  countScale: number;
  /** "project" keeps the project's own quality settings. */
  quality: QualityPreset | "project";
  autoplay: "project" | "on" | "off";
  interactive: boolean;
  transparent: boolean;
}

export const DEFAULT_EXPORT: ExportOptions = { title: "Image particles", countScale: 1, quality: "project", autoplay: "project", interactive: true, transparent: false };

/** Applies the export options and strips everything the player does not need. The input project is not modified. */
export function prepareExportProject(project: ImageProject, options: Partial<ExportOptions> = {}): ImageProject {
  const o = { ...DEFAULT_EXPORT, ...options };
  const clone = normalizeProject(JSON.parse(JSON.stringify(project)));
  const usesDepthMap = new Set<string>();
  for (const l of clone.layers) if (l.depth.method === "depthmap") for (const a of l.assets) usesDepthMap.add(a);
  clone.assets = clone.assets.map((a) => {
    if (!a.depthUrl || usesDepthMap.has(a.id)) return a;
    const { depthUrl: _unused, ...rest } = a;
    void _unused;
    return rest;
  });
  const pruned = pruneAssets(clone);
  const scale = Math.min(1, Math.max(0.05, o.countScale));
  for (const l of pruned.layers) {
    l.sampling.count = Math.max(500, Math.round(l.sampling.count * scale));
    // The emitted stream is a second particle population: a lighter export thins it by the same factor.
    l.emitter.count = Math.max(EMITTER_MIN_COUNT, Math.round(l.emitter.count * scale));
  }
  pruned.name = o.title.trim().slice(0, 120) || pruned.name;
  if (o.quality !== "project") pruned.render = applyQuality(pruned.render, o.quality);
  if (o.autoplay === "on") pruned.timeline.autoplay = true;
  if (o.autoplay === "off") pruned.timeline.autoplay = false;
  if (!o.interactive) pruned.interaction.enabled = false;
  if (o.transparent) pruned.background.mode = "transparent";
  return pruned;
}

/** JSON that is safe inside a <script> element: no "</script", no "<!--", no raw line separators. */
export function jsonForScript(json: string): string {
  return json.replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** JavaScript source that is safe inside a <script> element. */
export function jsForScript(js: string): string {
  return js.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

export const escapeHtml = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Page background for the project (the canvas paints its own, this only avoids a flash before the first frame). */
export function pageBackground(project: ImageProject): string {
  if (project.background.mode === "transparent") return "transparent";
  return /^#[0-9a-f]{6}$/i.test(project.background.color) ? project.background.color : "#000000";
}

export function buildStandaloneHtml(project: ImageProject, runtimeJs: string, title = project.name): string {
  const json = jsonForScript(JSON.stringify(project));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:${pageBackground(project)}}#ips{position:fixed;inset:0}</style>
</head>
<body>
<div id="ips" role="img" aria-label="${escapeHtml(title)}"></div>
<script type="application/json" id="ips-project">${json}</script>
<script>${jsForScript(runtimeJs)}
__ips.autoMount();</script>
</body>
</html>
`;
}

/** Classic script: defines window.ImageParticles and mounts every [data-image-particles] element with the embedded project. */
export function buildClassicJs(project: ImageProject, runtimeJs: string): string {
  const literal = jsonForScript(JSON.stringify(JSON.stringify(project)));
  return `${runtimeJs}
__ips.setDefaultProject(${literal});
window.ImageParticles = __ips;
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { __ips.autoMount(); });
else __ips.autoMount();
`;
}

/** ES module: default export is the player API, the project is embedded and mounted with mount(element). */
export function buildModuleJs(project: ImageProject, runtimeJs: string): string {
  const literal = jsonForScript(JSON.stringify(JSON.stringify(project)));
  return `${runtimeJs}
const __projectJson = ${literal};
__ips.setDefaultProject(__projectJson);
export default __ips;
export const mount = __ips.mount;
export const autoMount = __ips.autoMount;
export const project = JSON.parse(__projectJson);
`;
}

export function readmeFor(title: string, particles: number): string {
  return `${title}
${"=".repeat(title.length)}

Made with Image Particle Studio. About ${particles.toLocaleString("en-US")} particles.

index.html            Open it in a browser (or upload it anywhere): self-contained, no server needed.
image-particles.js    The same player as a classic <script>. Add <div data-image-particles style="height:480px"></div>
                      and <script src="image-particles.js"></script> to embed it in any page.
image-particles.mjs   The same player as an ES module: import ip from "./image-particles.mjs"; ip.mount(element);
project.json          The project (settings + source images). Import it in the studio with Project > Import.

The player needs WebGL2. Without it a static dot rendering is shown instead.
`;
}

/** Rough size, in bytes, of the standalone page for a project (before gzip). */
export function estimateStandaloneBytes(project: ImageProject, runtimeBytes: number): number {
  return JSON.stringify(project).length + runtimeBytes + 1200;
}
