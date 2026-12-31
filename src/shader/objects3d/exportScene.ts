/**
 * 3D scene code export. It plugs into the same three modes as the flat shader (../codePackage.ts):
 * Custom code, Website and Background. The script holds only the parts of the runtime this scene calls
 * (its shape builders, its layout, the stage) followed by the scene data and the final shader strings.
 */
import {
  buildPackage,
  type MountOptions,
  type PackageFile,
  type PackageSettings,
  type PackageSubject,
  type ShaderPackage,
} from "../codePackage";
import { commentSafe, escapeHtml, indent } from "../exporter";
import type { ShaderProject } from "../types";
import geometrySource from "./runtime/geometry.js?raw";
import layoutsSource from "./runtime/layouts.js?raw";
import mathSource from "./runtime/math.js?raw";
import modifiersSource from "./runtime/modifiers.js?raw";
import stageSource from "./runtime/stage.js?raw";
import textSource from "./runtime/text.js?raw";
import { buildRuntimeScene, type LayoutId, type ObjectScene } from "./scene";
import { familiesOf } from "./shapes";

export const SCENE_NAME = "3D scene";

type Resolve = (skin: string) => ShaderProject | null;

const LAYOUT_FN: Record<LayoutId, string> = {
  free: "layoutFree", orbit: "layoutOrbit", row: "layoutRow", grid: "layoutGrid", tower: "layoutTower", drop: "layoutDrop",
};

/* parts of the stage that only the studio preview uses */
const PREVIEW_ONLY = /\/\* preview-only:start[\s\S]*?preview-only:end \*\//g;

/* strings, templates, comments, regex literals, names, numbers, operators */
const JS_TOKEN = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*|(?<=(?:[=(,:[!&|?{};]|return)\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n])+\/[a-z]*|[A-Za-z_$][\w$]*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\.\.\.|\+\+|--|\?\?|\?\.|=>|\*\*|[=!]==?|[<>]=|&&|\|\||<<|>>|[+\-*/%&|^]=|\n|[^\S\n]+|./g;

/** Drops comments, indentation and optional spaces. Line breaks stay, so semicolon rules never change. */
function squeeze(source: string): string[] {
  const tokens: string[] = [];
  for (const t of source.match(JS_TOKEN) ?? []) {
    if (t.startsWith("//") || t.startsWith("/*")) continue;
    if (/^[^\S\n]+$/.test(t)) continue;
    if (t === "\n" && (tokens.length === 0 || tokens[tokens.length - 1] === "\n")) continue;
    tokens.push(t);
  }
  return tokens;
}

function print(tokens: string[]): string {
  let out = "", previous = "";
  for (const t of tokens) {
    const words = /[\w$]$/.test(previous) && /^(?:[\w$]|\.\d)/.test(t);
    const signs = /[+\-/]$/.test(previous) && /^[+\-/]/.test(t);
    if (words || signs) out += " ";
    out += t;
    previous = t;
  }
  return out.trim();
}

interface Chunk {
  name: string;
  tokens: string[];
}

/** One chunk per top-level declaration of a runtime module. */
function chunksOf(source: string): Chunk[] {
  const chunks: Chunk[] = [];
  let lines: string[] = [], name = "";
  const flush = () => {
    if (name) chunks.push({ name, tokens: squeeze(lines.join("\n") + "\n") });
    lines = [];
  };
  const bare = (source.match(JS_TOKEN) ?? []).filter((t) => !t.startsWith("//") && !t.startsWith("/*")).join("");
  for (const line of bare.split("\n")) {
    if (line.startsWith("import ")) continue;
    const start = /^(?:export )?(?:function|const|let) ([\w$]+)/.exec(line);
    if (start) {
      flush();
      name = start[1]!;
      lines.push(line.replace(/^export /, ""));
    } else lines.push(line);
  }
  flush();
  return chunks;
}

/** The runtime functions reachable from `entries`, in their original order. */
export function shakeRuntime(entries: string[]): string {
  const stage = stageSource.replace(PREVIEW_ONLY, "");
  const chunks = [mathSource, geometrySource, modifiersSource, layoutsSource, textSource, stage].flatMap(chunksOf);
  const byName = new Map(chunks.map((c) => [c.name, c]));
  const used = new Set<Chunk>();
  const queue = [...entries];
  while (queue.length) {
    const chunk = byName.get(queue.pop()!);
    if (!chunk || used.has(chunk)) continue;
    used.add(chunk);
    chunk.tokens.forEach((t, i) => {
      if (/^[A-Za-z_$]/.test(t) && chunk.tokens[i - 1] !== ".") queue.push(t);
      /* names used inside template strings */
      else if (t[0] === "`") queue.push(...(t.match(/[A-Za-z_$][\w$]*/g) ?? []).filter((n) => n !== chunk.name));
    });
  }
  return chunks.filter((c) => used.has(c)).map((c) => print(c.tokens)).join("\n");
}

/** The headline the scene paints behind its objects, if it is showing one. */
export function headlineOf(scene: ObjectScene): string | null {
  if (scene.backdrop !== "text") return null;
  return scene.text.replace(/\\n/g, "\n").trim() || null;
}

/** Runtime, scene data and the createStage() options, ready to sit inside a function or a module. */
function compile(scene: ObjectScene, resolve: Resolve, pointer: boolean, maxDpr: number) {
  const runtime = buildRuntimeScene(scene, resolve);
  const families = new Set<string>();
  for (const spec of runtime.shapes) familiesOf(spec, families);
  const layout = LAYOUT_FN[scene.layout];
  const entries = ["createStage", layout, ...families, ...(runtime.text ? ["paintText"] : [])];

  /* materials often share a vertex shader: write each one once */
  const vertex: string[] = [];
  const shared = (src: string): string => `@@${vertex.includes(src) ? vertex.indexOf(src) : vertex.push(src) - 1}`;
  const data = JSON.stringify({
    ...runtime,
    programs: runtime.programs.map((p) => ({ ...p, vs: shared(p.vs) })),
    objects: runtime.objects.map((o, i) => ({ ...o, id: i, x: Math.round(o.x * 1000) / 1000, y: Math.round(o.y * 1000) / 1000 })),
  }).replace(/"@@(\d+)"/g, "V$1");

  const core = `${shakeRuntime(entries)}
${vertex.map((src, i) => `const V${i}=${JSON.stringify(src)};`).join("\n")}
const SCENE=${data};`;

  const options = [
    `build:{${[...families].join(",")}}`,
    `layout:${layout}`,
    ...(runtime.text ? ["text:paintText"] : []),
    ...(pointer ? [] : ["pointer:false"]),
    ...(maxDpr < 1.75 ? [`maxDpr:${maxDpr}`] : []),
  ];
  return { core, kit: (...extra: string[]): string => `{${[...options, ...extra].join(",")}}` };
}

/** Each copy on a page gets its own objects: a thrown one remembers where it landed. */
const SCENE_COPY = "Object.assign({},SCENE,{objects:SCENE.objects.map((o)=>Object.assign({},o))})";

const counted = (scene: ObjectScene): string => `${scene.objects.length} object${scene.objects.length === 1 ? "" : "s"}`;

/** The script for the website and background modes: one stage in every matching block. */
function mountScript(scene: ObjectScene, resolve: Resolve, o: MountOptions, fileName: string): string {
  const { core, kit } = compile(scene, resolve, o.pointer, o.maxDpr);
  return `/* ${SCENE_NAME} — ${fileName}
 * Generated by Particle Studio · 3D builder (${counted(scene)})
 *
 * Mounts into every element with data-ps-3d="${o.id}".
 * window.ParticleObjects["${o.id}"].init() / .destroy() for dynamic pages.
 */
(function () {
"use strict";
${core}

const ID = ${JSON.stringify(o.id)};
const SELECTOR = '[data-ps-3d="' + ID + '"]';
const mounted = new Map();

function mount(root) {
  if (mounted.has(root)) return;
  const canvas = document.createElement("canvas");
  canvas.className = ID + "__canvas";
  canvas.setAttribute("aria-hidden", "true");
  root.insertBefore(canvas, root.firstChild);
  const stage = createStage(canvas, ${kit(`area:${o.area === "parent" ? "root.parentElement||root" : "root"}`)});
  if (!stage) {
    /* no WebGL2: the CSS behind stays visible */
    canvas.remove();
    return;
  }
  stage.set(${SCENE_COPY});
  mounted.set(root, () => {
    stage.destroy();
    const lose = canvas.getContext("webgl2").getExtension("WEBGL_lose_context");
    if (lose) lose.loseContext();
    canvas.remove();
    mounted.delete(root);
  });
}

/* for single-page apps: call init() after adding a block, destroy() before removing it */
const init = (scope) => (scope || document).querySelectorAll(SELECTOR).forEach(mount);
const destroy = () => Array.from(mounted.values()).forEach((remove) => remove());
window.ParticleObjects = window.ParticleObjects || {};
window.ParticleObjects[ID] = { init: init, destroy: destroy };

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init());
else init();
})();
`;
}

const MIME = { html: "text/html", css: "text/css", js: "text/javascript", text: "text/plain", json: "application/json" };

/** The "Custom code" files: a complete page, a React component and the scene file. */
function customFiles(
  scene: ObjectScene,
  resolve: Resolve,
  options: Parameters<PackageSubject["custom"]>[0],
  sceneJson: () => string,
): PackageFile[] {
  const { core, kit } = compile(scene, resolve, options.pointer, options.maxDpr);
  const headline = headlineOf(scene);
  const note = `/* ${SCENE_NAME} — generated by Particle Studio · 3D builder (${counted(scene)}) */`;

  const script = `${note}
(() => {
${core}
const canvas=document.getElementById("object3d");
const stage=createStage(canvas,${kit()});
if(stage)stage.set(SCENE);
else canvas.replaceWith("This scene needs WebGL2.");
})();
`;

  const words = headline !== null
    ? `<h1 class="sr-only">${escapeHtml(headline)}</h1>`
    : options.content
      ? `<main class="hero">
  <h1>${escapeHtml(options.heading.trim() || SCENE_NAME)}</h1>
  <p>${escapeHtml(options.tagline.trim() || "Replace this text with your own content.")}</p>
</main>`
      : "";

  const css = `${note}
html,body{margin:0;background:${scene.background};color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
#object3d{display:block;width:100%;height:100vh;height:100dvh;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
${headline !== null ? `.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}
` : options.content ? `.hero{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:32px;text-align:center;pointer-events:none;text-shadow:0 4px 30px rgba(0,0,0,.4)}
.hero h1{margin:0;font-size:clamp(2rem,8vw,5rem);line-height:1.02}
.hero p{margin:14px 0 0;opacity:.85}
` : ""}`;

  const label = options.pointer ? "Interactive 3D objects. Drag to throw, tap to spin." : "Animated 3D objects.";
  const page = (styleTag: string, scriptTag: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${SCENE_NAME}</title>
${styleTag}
</head>
<body>
<canvas id="object3d" role="img" aria-label="${label}"></canvas>
${words ? `${words}\n` : ""}${scriptTag}
</body>
</html>
`;

  const react = `// @ts-nocheck — the 3D runtime below is plain JavaScript
/**
 * ${SCENE_NAME} — generated by Particle Studio · 3D builder (${counted(scene)})
 *
 * Drop this file into your project and render <ObjectScene />.
 * It fills its parent, so give the parent a size:
 *
 *   <div style={{ height: "70vh", background: "${scene.background}" }}><ObjectScene /></div>
 */
import { useEffect, useRef } from "react";

${core}

export function ObjectScene({ className, style, paused = false }) {
  const canvasRef = useRef(null);
  const stageRef = useRef(null);

  useEffect(() => {
    const stage = createStage(canvasRef.current, ${kit()});
    if (!stage) return;
    stageRef.current = stage;
    stage.set(${SCENE_COPY});
    return () => {
      stage.destroy();
      stageRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (stageRef.current) stageRef.current.setActive(!paused);
  }, [paused]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      role="img"
      aria-label="${label}"
      style={{ display: "block", width: "100%", height: "100%", touchAction: "pan-y", ...style }}
    />
  );
}

export default ObjectScene;
`;

  const readme = `# ${SCENE_NAME}

Generated by Particle Studio · 3D builder (${counted(scene)}). No libraries.

## Files

- index.html — a full-screen page with the scene
- all-in-one.html — the same page as a single file
- style.css — layout
- script.js — the WebGL2 runtime, shapes, materials and scene data
- react/ObjectScene.tsx — the same scene as a React component
- scene.json — load it from the Export menu's Project tab to keep editing

## Run it

Open index.html in a browser. WebGL2 is required (all current browsers).

To add the scene to a page you already have, use the Website or Background export instead.
`;

  return [
    { name: "all-in-one.html", content: page(`<style>\n${indent(css.trimEnd(), "  ")}\n</style>`, `<script>\n${script.replace(/<\/script/gi, "<\\/script").trimEnd()}\n</script>`), mime: MIME.html },
    { name: "index.html", content: page('<link rel="stylesheet" href="style.css">', '<script src="script.js"></script>'), mime: MIME.html },
    { name: "style.css", content: css, mime: MIME.css },
    { name: "script.js", content: script, mime: MIME.js },
    { name: "react/ObjectScene.tsx", content: react, mime: MIME.text },
    { name: "scene.json", content: sceneJson(), mime: MIME.json },
    { name: "README.md", content: readme, mime: MIME.text },
  ];
}

/** Describes a 3D scene to the shared packager. */
export function objectSubject(scene: ObjectScene, resolve: Resolve, settings: PackageSettings, sceneJson: () => string): PackageSubject {
  /* a transparent export drops the backdrop, so the page shows between the objects */
  const shown: ObjectScene = settings.transparent && settings.mode !== "custom" ? { ...scene, backdrop: "none" } : scene;
  return {
    name: SCENE_NAME,
    noun: "3D scene",
    attribute: "data-ps-3d",
    api: "ParticleObjects",
    fallback: shown.backdrop === "none" ? "transparent" : shown.background,
    drawnText: headlineOf(shown),
    maskUrl: null,
    mount: (options, fileName) => mountScript(shown, resolve, options, commentSafe(fileName)),
    notes: {
      script: "the WebGL2 runtime, shapes, materials and scene data",
      tune: (js) => `Objects, sizes and motion: SCENE in ${js}.`,
      backgroundTune: (css, js) => `Opacity and the dark veil are in ${css}; objects, sizes and motion are in SCENE in ${js}.`,
      clicks: settings.pointer
        ? "The layer itself catches no clicks. Dragging is read from the section and starts only on an object; links, buttons and fields keep their clicks."
        : "pointer-events:none lets every click and scroll through.",
      fallback: shown.backdrop === "none"
        ? "The block has no backdrop of its own, so your page shows through."
        : "Without WebGL2 or JavaScript the block shows the scene's background colour.",
    },
    custom: (options) => ({ files: customFiles(shown, resolve, options, sceneJson), maskUrl: null, script: "script.js" }),
  };
}

export function buildObjectPackage(
  scene: ObjectScene,
  resolve: Resolve,
  settings: PackageSettings,
  sceneJson: () => string,
): ShaderPackage {
  return buildPackage(objectSubject(scene, resolve, settings, sceneJson), settings);
}
