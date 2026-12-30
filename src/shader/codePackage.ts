/**
 * Code export packages for Shader Studio — shared by the flat shader and the 3D builder.
 *
 *   custom     — a complete page (plus the React component, GLSL and project file)
 *   website    — a self-contained block to paste into an existing page
 *   background — a layer that goes behind the content of a section you already have
 *
 * A PackageSubject describes what is being packaged; everything around it (snippet, scoped CSS,
 * demo page, README, class and file names, ZIP) is written once, here.
 * The flat shader runs createShader(); 3D scenes run createStage() (objects3d/exportScene.ts).
 */
import {
  buildZip,
  commentSafe,
  describeShader,
  escapeHtml,
  generateShaderCode,
  indent,
  prepareExport,
  shaderCore,
  slugify,
} from "./exporter";
import type { MaskPixels } from "./mask";
import type { ShaderProject } from "./types";

/* ───────────────────────── options ───────────────────────── */

export const PACKAGE_MODES = [
  { id: "custom", label: "Custom code", hint: "A complete page, plus React, GLSL and the project file." },
  { id: "website", label: "Website", hint: "A scoped block you paste into any page. It won't restyle the rest of it." },
  { id: "background", label: "Background", hint: "Sits behind a section you already have, without moving its content." },
] as const;
export type PackageMode = (typeof PACKAGE_MODES)[number]["id"];

export const ROOT_TAGS = ["section", "div", "article", "header", "main", "aside", "figure"] as const;
export type RootTag = (typeof ROOT_TAGS)[number];

export const BLOCK_HEIGHTS = [
  { id: "screen", label: "Full screen", css: "100vh" },
  { id: "tall", label: "Tall · 70vh", css: "70vh" },
  { id: "medium", label: "Medium · 480px", css: "480px" },
  { id: "banner", label: "Banner · 280px", css: "280px" },
] as const;
export type BlockHeightId = (typeof BLOCK_HEIGHTS)[number]["id"];

/** highest device pixel ratio the export renders at; "High" matches the preview */
export const QUALITY_LEVELS = { High: 1.75, Medium: 1.25, Low: 1 } as const;
export type Quality = keyof typeof QUALITY_LEVELS;

export interface FileNames {
  html: string;
  css: string;
  js: string;
}

export interface PackageSettings {
  mode: PackageMode;
  pointer: boolean;
  quality: Quality;
  /** show placeholder text (custom page and website block) */
  content: boolean;
  /** empty = project name */
  heading: string;
  tagline: string;
  tag: RootTag;
  height: BlockHeightId;
  /** empty = derived from the project name */
  websiteClass: string;
  backgroundClass: string;
  /** optional CSS selector of the section that gets the background */
  hostSelector: string;
  /** background layer opacity, 20–100 */
  opacity: number;
  /** black veil over the background so text stays readable, 0–70 */
  dim: number;
  /** 3D scenes only: drop the backdrop so the page shows through between the objects */
  transparent: boolean;
  files: { website: FileNames; background: FileNames };
}

export const DEFAULT_FILE_NAMES: PackageSettings["files"] = {
  website: { html: "snippet.html", css: "styles.css", js: "script.js" },
  background: { html: "snippet.html", css: "background.css", js: "background.js" },
};

export const DEFAULT_PACKAGE_SETTINGS: PackageSettings = {
  mode: "custom",
  pointer: true,
  quality: "High",
  content: true,
  heading: "",
  tagline: "",
  tag: "section",
  height: "tall",
  websiteClass: "",
  backgroundClass: "",
  hostSelector: "",
  opacity: 100,
  dim: 0,
  transparent: false,
  files: DEFAULT_FILE_NAMES,
};

export interface PackageFile {
  /** path inside the ZIP */
  name: string;
  content: string;
  mime: string;
}

export interface ShaderPackage {
  mode: PackageMode;
  files: PackageFile[];
  zipName: string;
  /** the embedded mask texture, so a preview can collapse it */
  maskUrl: string | null;
  /** root class used by the website and background modes */
  className: string;
  fileNames: FileNames;
  /** true when the typed section selector was not safe to write into CSS */
  selectorRejected: boolean;
}

/* ───────────────────────── input clean-up ───────────────────────── */

export function cleanClassName(value: string, fallback: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 48)
    .replace(/[-_]+$/, "");
  return cleaned || fallback;
}

/** A bare file name (no folders, no spaces) with the right extension. */
export function cleanFileName(value: string, extension: "html" | "css" | "js", fallback: string): string {
  const base = (value.split(/[\\/]/).pop() ?? "")
    .trim()
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 60);
  return base ? `${base}.${extension}` : fallback;
}

function fileNamesFor(mode: "website" | "background", names: FileNames): FileNames {
  const fallback = DEFAULT_FILE_NAMES[mode];
  const html = cleanFileName(names.html, "html", fallback.html);
  return {
    /* demo.html is written by the export itself */
    html: html.toLowerCase() === "demo.html" ? fallback.html : html,
    css: cleanFileName(names.css, "css", fallback.css),
    js: cleanFileName(names.js, "js", fallback.js),
  };
}

/**
 * The section selector is written into a stylesheet, so anything that could end the rule
 * and start another one is refused. Returns "" for an empty or unsafe value.
 */
export function cleanSelector(value: string): string {
  const selector = value.trim();
  if (!selector || selector.length > 200) return "";
  if (/[{};@\\<\r\n]|\/\*|\*\//.test(selector)) return "";
  if (!/^[\w\s.#:[\]="'>+~*,()^$|-]+$/.test(selector)) return "";
  /* an open quote or bracket would swallow the rest of the stylesheet */
  let depth = 0;
  let quote = "";
  for (const ch of selector) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") {
      if (--depth < 0) return "";
    }
  }
  return depth === 0 && !quote && !/^[,>+~]|[,>+~]$/.test(selector) ? selector : "";
}

/* ───────────────────────── shared pieces ───────────────────────── */

const MIME = { html: "text/html", css: "text/css", js: "text/javascript", text: "text/plain", json: "application/json" };

const clamp = (value: number, min: number, max: number): number =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : max;

const textMaskOf = (p: ShaderProject): string | null =>
  p.mask.enabled && p.mask.source.kind === "text" ? p.mask.source.text : null;

/** Painted behind the canvas: visible without JavaScript or WebGL2. */
function fallbackGradient(p: ShaderProject): string {
  const colors = p.palette.length ? p.palette : ["#101018"];
  const first = colors[0] ?? "#101018";
  const middle = colors[Math.floor((colors.length - 1) / 2)] ?? first;
  const last = colors[colors.length - 1] ?? first;
  return `linear-gradient(135deg, ${first}, ${middle} 55%, ${last})`;
}

export interface MountOptions {
  id: string;
  /** which element feels the pointer */
  area: "root" | "parent";
  pointer: boolean;
  maxDpr: number;
}

/** Anything the three code export types can package. */
export interface PackageSubject {
  name: string;
  /** what the comments, demo pages and READMEs call it */
  noun: string;
  /** the script mounts into elements carrying this data attribute */
  attribute: string;
  /** window.<api>[id].init() / .destroy() */
  api: string;
  /** CSS background painted behind the canvas: visible without JavaScript or WebGL2 */
  fallback: string;
  /** words the art draws itself, so the HTML heading is for screen readers only */
  drawnText: string | null;
  maskUrl: string | null;
  /** the script for the website and background modes */
  mount: (options: MountOptions, fileName: string) => string;
  /** README lines that differ between kinds */
  notes: {
    script: string;
    tune: (js: string) => string;
    backgroundTune: (css: string, js: string) => string;
    clicks: string;
    fallback: string;
  };
  /** the files of the "Custom code" mode, plus the name of their main script */
  custom: (options: { content: boolean; heading: string; tagline: string; pointer: boolean; maxDpr: number }) => {
    files: PackageFile[];
    maskUrl: string | null;
    script: string;
  };
}

/**
 * The script for the website and background modes: it finds every matching block, gives it
 * a canvas, pauses when off screen and rebuilds after a lost GPU context.
 */
function mountScript(p: ShaderProject, maskUrl: string | null, o: MountOptions, header: string): string {
  return `${header}
(function () {
  "use strict";

${shaderCore(p, maskUrl)}

  const ID = ${JSON.stringify(o.id)};
  const SELECTOR = '[data-ps-shader="' + ID + '"]';
  const mounted = new Map();

  function mount(root) {
    if (mounted.has(root)) return;
    const area = ${o.area === "parent" ? "root.parentElement || root" : "root"};
    let canvas = null;
    let stop = function () {};
    let visible = true;

    const onLost = (event) => event.preventDefault();
    const onRestored = () => { release(); start(); };

    function release() {
      if (!canvas) return;
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      stop();
      canvas.remove();
      canvas = null;
    }

    function start() {
      canvas = document.createElement("canvas");
      canvas.className = ID + "__canvas";
      canvas.setAttribute("aria-hidden", "true");
      root.insertBefore(canvas, root.firstChild);
      stop = createShader(canvas, () => !visible, { area: area, maxDpr: ${o.maxDpr}, pointer: ${o.pointer} });
      if (canvas.hasAttribute("data-shader-error")) {
        /* no WebGL2: the CSS gradient behind stays visible */
        canvas.remove();
        canvas = null;
        return;
      }
      canvas.addEventListener("webglcontextlost", onLost);
      canvas.addEventListener("webglcontextrestored", onRestored);
    }

    const watcher = "IntersectionObserver" in window
      ? new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; }, { rootMargin: "120px" })
      : null;
    if (watcher) watcher.observe(root);
    start();

    mounted.set(root, () => {
      if (watcher) watcher.disconnect();
      release();
      mounted.delete(root);
    });
  }

  /* for single-page apps: call init() after adding a block, destroy() before removing it */
  const init = (scope) => (scope || document).querySelectorAll(SELECTOR).forEach(mount);
  const destroy = () => Array.from(mounted.values()).forEach((remove) => remove());
  window.ParticleShaders = window.ParticleShaders || {};
  window.ParticleShaders[ID] = { init: init, destroy: destroy };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init());
  else init();
})();
`;
}

const scriptHeader = (p: ShaderProject, fileName: string, id: string): string =>
  `/* ${commentSafe(p.name)} — ${fileName}
 * Generated by Particle Studio · Shader Studio (${describeShader(p)})
 *
 * Mounts into every element with data-ps-shader="${id}".
 * window.ParticleShaders["${id}"].init() / .destroy() for dynamic pages.
 */`;

/** Inlines a stylesheet and a script so the demo opens straight from the file system. */
const demoPage = (title: string, css: string, body: string, js: string): string => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${title}</title>
    <style>
${indent(css.trimEnd(), "      ")}
    </style>
  </head>
  <body>
${indent(body.trimEnd(), "    ")}
    <script>
${indent(js.replace(/<\/script/gi, "<\\/script").trimEnd(), "      ")}
    </script>
  </body>
</html>
`;

const DEMO_BASE_CSS = `body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #0d0e14; color: #eceef5; }`;

/* ───────────────────────── website integration ───────────────────────── */

function websiteFiles(
  subject: PackageSubject,
  s: PackageSettings,
  id: string,
  names: FileNames,
): PackageFile[] {
  const height = (BLOCK_HEIGHTS.find((h) => h.id === s.height) ?? BLOCK_HEIGHTS[1]).css;
  const { name, noun, attribute, api, maskUrl, notes, drawnText: maskText } = subject;
  const heading = escapeHtml(s.heading.trim() || name);
  const tagline = escapeHtml(s.tagline.trim() || "Replace this text with your own content.");
  const tag = ROOT_TAGS.includes(s.tag) ? s.tag : "section";

  const inner = maskText !== null
    ? `    <h2 class="${id}__hidden">${escapeHtml(maskText)}</h2>\n`
    : s.content
      ? `    <h2 class="${id}__title">${heading}</h2>\n    <p class="${id}__text">${tagline}</p>\n`
      : "";

  const block = `<${tag} class="${id}" ${attribute}="${id}">
  <div class="${id}__content">
${inner}    <!-- put your own content here -->
  </div>
</${tag}>`;

  const css = `/* ${commentSafe(name)} — ${names.css}
   Every rule is scoped to .${id}, so the rest of your page is left alone. */
.${id} {
  --ps-height: ${height};
  --ps-radius: 0px;
  --ps-text: #ffffff;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  min-height: var(--ps-height);
  border-radius: var(--ps-radius);
  background: ${subject.fallback};
  color: var(--ps-text);
}

.${id} > .${id}__canvas {
  position: absolute !important;
  inset: 0 !important;
  z-index: 0;
  display: block !important;
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  margin: 0 !important;
  touch-action: pan-y;
}

.${id} > .${id}__content {
  position: relative;
  z-index: 1;
  box-sizing: border-box;
  max-width: 46rem;
  padding: clamp(24px, 6vw, 72px);
  text-align: center;
  text-shadow: 0 4px 30px rgba(0, 0, 0, 0.4);
}

.${id}__title {
  margin: 0;
  color: inherit;
  font-size: clamp(2rem, 6vw, 4rem);
  line-height: 1.05;
}

.${id}__text {
  margin: 14px 0 0;
  color: inherit;
  opacity: 0.85;
}
${maskText !== null ? `
/* the ${noun} draws the words; this heading is for screen readers */
.${id}__hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
}
` : ""}`;

  const js = subject.mount({ id, area: "root", pointer: s.pointer, maxDpr: QUALITY_LEVELS[s.quality] }, names.js);

  const snippet = `<!-- 1. In <head>:  <link rel="stylesheet" href="${names.css}"> -->

<!-- 2. Where the block should appear -->
${block}

<!-- 3. Once per page, after the block or before </body> -->
<script src="${names.js}" defer></script>
`;

  const demo = demoPage(
    `${escapeHtml(name)} — website integration demo`,
    `${DEMO_BASE_CSS}\n.demo-copy { max-width: 46rem; margin: 0 auto; padding: 48px 24px; line-height: 1.6; }\n\n${css}`,
    `<p class="demo-copy">This paragraph belongs to your page. The ${noun} block below is self-contained.</p>\n${block}\n<p class="demo-copy">The page carries on normally after the block.</p>`,
    js,
  );

  const readme = `# ${name} — website integration

A ${noun} block for an existing page. Its CSS only targets .${id}.

## Files

- ${names.html} — the block to paste in
- ${names.css} — scoped styles
- ${names.js} — ${notes.script}${maskUrl ? " (mask included)" : ""}
- demo.html — a working example in one file; open it first

## Install

1. Copy ${names.css} and ${names.js} into your project.
2. Add <link rel="stylesheet" href="${names.css}"> to <head>.
3. Paste the block from ${names.html} where you want it.
4. Add <script src="${names.js}" defer></script> once.
5. Fix the two paths if the files live in another folder.

## Adjust

- Height, corners and text colour: --ps-height, --ps-radius, --ps-text at the top of ${names.css}.
- ${notes.tune(names.js)}
- Several copies of the block can share one script. Each uses its own WebGL context, and browsers
  limit how many can be open (usually around 16).
- React, Vue and similar: call window.${api}["${id}"].init() after the block is in the DOM,
  and .destroy() before removing it.
- ${notes.fallback}
`;

  return [
    { name: names.html, content: snippet, mime: MIME.html },
    { name: names.css, content: css, mime: MIME.css },
    { name: names.js, content: js, mime: MIME.js },
    { name: "demo.html", content: demo, mime: MIME.html },
    { name: "README.md", content: readme, mime: MIME.text },
  ];
}

/* ───────────────────────── section background ───────────────────────── */

function backgroundFiles(
  subject: PackageSubject,
  s: PackageSettings,
  id: string,
  names: FileNames,
  selector: string,
): PackageFile[] {
  const opacity = clamp(s.opacity, 20, 100) / 100;
  const dim = s.dim > 0 ? clamp(s.dim, 0, 70) / 100 : 0;
  const { name, noun, attribute, api, maskUrl, notes, drawnText: maskText } = subject;
  const layer = `<div class="${id}" ${attribute}="${id}" aria-hidden="true"></div>`;

  const css = `/* ${commentSafe(name)} — ${names.css}
   A background layer for one section. It takes no space and catches no clicks. */

/* The section that holds the layer becomes its frame.
   :where() has no specificity, so your own styles always win. */
:where(:has(> .${id})) {
  position: relative;
  isolation: isolate;
}
${selector ? `
:where(${selector}) {
  position: relative;
  isolation: isolate;
}
` : ""}
.${id} {
  position: absolute !important;
  inset: 0 !important;
  z-index: -1 !important;
  display: block !important;
  margin: 0 !important;
  padding: 0 !important;
  width: auto !important;
  height: auto !important;
  max-width: none !important;
  overflow: hidden;
  border-radius: inherit;
  pointer-events: none !important;
  opacity: ${opacity};
  background: ${subject.fallback};
}

.${id} > .${id}__canvas {
  position: absolute;
  inset: 0;
  display: block !important;
  width: 100% !important;
  height: 100% !important;
  max-width: none !important;
  margin: 0 !important;
}
${dim > 0 ? `
/* veil that keeps text readable on top of bright ${noun}s */
.${id}::after {
  content: "";
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, ${dim});
}
` : ""}`;

  const js = subject.mount({ id, area: "parent", pointer: s.pointer, maxDpr: QUALITY_LEVELS[s.quality] }, names.js);

  const snippet = `<!-- 1. In <head>:  <link rel="stylesheet" href="${names.css}"> -->

<!-- 2. Make this the FIRST child of the section that should get the background -->
${layer}

<!-- 3. Once per page, before </body> -->
<script src="${names.js}" defer></script>
`;

  const demo = demoPage(
    `${escapeHtml(name)} — section background demo`,
    `${DEMO_BASE_CSS}
.demo-hero { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px; min-height: 100vh; padding: 48px 24px; box-sizing: border-box; text-align: center; color: #fff; text-shadow: 0 4px 30px rgba(0, 0, 0, 0.4); }
.demo-hero h1 { margin: 0; font-size: clamp(2.2rem, 8vw, 5rem); line-height: 1.02; }
.demo-hero p { margin: 0; max-width: 34rem; }
.demo-hero button { font: inherit; padding: 12px 22px; border: 0; border-radius: 999px; background: #fff; color: #111; cursor: pointer; }
.demo-next { max-width: 46rem; margin: 0 auto; padding: 56px 24px; line-height: 1.6; }

${css}`,
    `<section class="demo-hero">
  ${layer}
  <h1${maskText !== null ? ' style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)"' : ""}>${escapeHtml(maskText ?? "Your existing section")}</h1>
  <p>This content was not changed. The ${noun} sits behind it.</p>
  <button type="button" onclick="this.textContent = 'Clicks still work'">Try this button</button>
</section>
<p class="demo-next">The next section is unaffected.</p>`,
    js,
  );

  const readme = `# ${name} — section background

Puts the ${noun} behind a section you already have.

## Files

- ${names.html} — the one line to paste in
- ${names.css} — styles for the layer
- ${names.js} — ${notes.script}${maskUrl ? " (mask included)" : ""}
- demo.html — a working example in one file; open it first

## Install

1. Copy ${names.css} and ${names.js} into your project.
2. Add <link rel="stylesheet" href="${names.css}"> to <head>.
3. Paste this as the first child of your section:

   ${layer}

4. Add <script src="${names.js}" defer></script> once, before </body>.

## Why it doesn't break your layout

- The layer is position:absolute, so it takes no space.
- z-index:-1 inside an isolated section puts it above the section's own background and below its content.
- ${notes.clicks}
- The section only gains position:relative and isolation:isolate.
${selector ? `  Your selector (${selector}) gets those two as well.\n` : ""}
## Good to know

- The section sets the size. A section with no height shows no background.
- A solid background on an element inside the section covers the ${noun}; make it transparent.
- ${notes.backgroundTune(names.css, names.js)}
- React, Vue and similar: call window.${api}["${id}"].init() after the layer is in the DOM,
  and .destroy() before removing it.
- :has() needs a current browser. In older ones, add position:relative; isolation:isolate to the section.
`;

  return [
    { name: names.html, content: snippet, mime: MIME.html },
    { name: names.css, content: css, mime: MIME.css },
    { name: names.js, content: js, mime: MIME.js },
    { name: "demo.html", content: demo, mime: MIME.html },
    { name: "README.md", content: readme, mime: MIME.text },
  ];
}

/* ───────────────────────── package ───────────────────────── */

/** The three code export types for any subject. */
export function buildPackage(subject: PackageSubject, settings: PackageSettings): ShaderPackage {
  const slug = slugify(subject.name);
  const autoClass = cleanClassName(`ps-${slug}`, "ps-shader");
  const mode = settings.mode;

  if (mode === "custom") {
    const custom = subject.custom({
      content: settings.content || subject.drawnText !== null,
      heading: settings.heading,
      tagline: settings.tagline,
      pointer: settings.pointer,
      maxDpr: QUALITY_LEVELS[settings.quality],
    });
    return {
      mode,
      zipName: `${slug}-custom.zip`,
      maskUrl: custom.maskUrl,
      className: autoClass,
      fileNames: { html: "index.html", css: "style.css", js: custom.script },
      selectorRejected: false,
      files: custom.files,
    };
  }

  const names = fileNamesFor(mode, settings.files[mode]);

  if (mode === "website") {
    const id = cleanClassName(settings.websiteClass, autoClass);
    return {
      mode,
      zipName: `${slug}-website-integration.zip`,
      maskUrl: subject.maskUrl,
      className: id,
      fileNames: names,
      selectorRejected: false,
      files: websiteFiles(subject, settings, id, names),
    };
  }

  const id = cleanClassName(settings.backgroundClass, `${autoClass}-bg`);
  const selector = cleanSelector(settings.hostSelector);
  return {
    mode,
    zipName: `${slug}-background.zip`,
    maskUrl: subject.maskUrl,
    className: id,
    fileNames: names,
    selectorRejected: settings.hostSelector.trim() !== "" && selector === "",
    files: backgroundFiles(subject, settings, id, names, selector),
  };
}

/* ───────────────────────── the flat shader ───────────────────────── */

function shaderSubject(project: ShaderProject, mask: MaskPixels | null): PackageSubject {
  /* only the website and background modes embed the mask here; custom code prepares its own */
  const { p, maskUrl } = prepareExport(project, mask);
  return {
    name: project.name,
    noun: "shader",
    attribute: "data-ps-shader",
    api: "ParticleShaders",
    fallback: fallbackGradient(p),
    drawnText: textMaskOf(project),
    maskUrl,
    mount: (options, fileName) => mountScript(p, maskUrl, options, scriptHeader(p, fileName, options.id)),
    notes: {
      script: "the WebGL2 runtime, shader and settings",
      tune: (js) => `Colours and motion of the shader: CONFIG in ${js}.`,
      backgroundTune: (css, js) => `Opacity and the dark veil are in ${css}; colours and motion are in CONFIG in ${js}.`,
      clicks: "pointer-events:none lets every click and scroll through.",
      fallback: "Without WebGL2 or JavaScript the block shows a gradient made from the shader's colours.",
    },
    custom: (options) => {
      const code = generateShaderCode(project, mask, options);
      return {
        maskUrl: code.maskUrl,
        script: "shader.js",
        files: [
          { name: "all-in-one.html", content: code.standaloneHtml, mime: MIME.html },
          { name: "index.html", content: code.html, mime: MIME.html },
          { name: "style.css", content: code.css, mime: MIME.css },
          { name: "shader.js", content: code.javascript, mime: MIME.js },
          { name: "react/ShaderBackground.tsx", content: code.react, mime: MIME.text },
          { name: "shader.frag", content: code.fragment, mime: MIME.text },
          { name: "project.json", content: code.json, mime: MIME.json },
          { name: "README.md", content: code.readme, mime: MIME.text },
        ],
      };
    },
  };
}

export function buildShaderPackage(
  project: ShaderProject,
  mask: MaskPixels | null,
  settings: PackageSettings = DEFAULT_PACKAGE_SETTINGS,
): ShaderPackage {
  return buildPackage(shaderSubject(project, mask), settings);
}

export const packageZip = (pkg: ShaderPackage): Blob => buildZip(pkg.files);
