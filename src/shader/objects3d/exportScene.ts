/**
 * Minimal export: three files. script.js holds only the parts of the runtime this scene calls
 * (its shape builders, its layout, the stage) followed by the scene data and the final shader strings.
 */
import type { ShaderProject } from "../types";
import geometrySource from "./runtime/geometry.js?raw";
import layoutsSource from "./runtime/layouts.js?raw";
import mathSource from "./runtime/math.js?raw";
import stageSource from "./runtime/stage.js?raw";
import textSource from "./runtime/text.js?raw";
import { buildRuntimeScene, type LayoutId, type ObjectScene } from "./scene";
import { familiesOf } from "./shapes";

export interface ExportFile {
  name: string;
  content: string;
}

const LAYOUT_FN: Record<LayoutId, string> = {
  free: "layoutFree", orbit: "layoutOrbit", row: "layoutRow", grid: "layoutGrid", tower: "layoutTower", drop: "layoutDrop",
};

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
  const chunks = [mathSource, geometrySource, layoutsSource, textSource, stageSource].flatMap(chunksOf);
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

export function buildExport(scene: ObjectScene, resolve: (skin: string) => ShaderProject | null): ExportFile[] {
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

  const script = `(() => {
${shakeRuntime(entries)}
${vertex.map((src, i) => `const V${i}=${JSON.stringify(src)};`).join("\n")}
const SCENE=${data};
const stage=createStage(document.getElementById("object3d"),{build:{${[...families].join(",")}},layout:${layout}${runtime.text ? ",text:paintText" : ""}});
if(stage)stage.set(SCENE);
else document.body.textContent="This scene needs WebGL2.";
})();
`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>3D scene</title>
<link rel="stylesheet" href="style.css">
</head>
<body>
<canvas id="object3d" role="img" aria-label="Interactive 3D objects. Drag to throw, tap to spin."></canvas>
<script src="script.js"></script>
</body>
</html>
`;

  const css = `html,body{margin:0;background:${scene.background};color:#fff;font-family:system-ui,sans-serif}
#object3d{display:block;width:100%;height:100vh;height:100dvh;touch-action:pan-y;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent}
#object3d.over{cursor:grab}
#object3d.grabbing{cursor:grabbing}
`;

  return [
    { name: "index.html", content: html },
    { name: "style.css", content: css },
    { name: "script.js", content: script },
  ];
}
