import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
  DEFAULT_PACKAGE_SETTINGS,
  PACKAGE_MODES,
  ROOT_TAGS,
  buildShaderPackage,
  cleanClassName,
  cleanFileName,
  cleanSelector,
  type PackageSettings,
  type ShaderPackage,
} from "../../src/shader/codePackage";
import { DEFAULT_PROJECT, cloneProject, normalizeProject } from "../../src/shader/project";
import { SHADER_PRESETS } from "../../src/shader/presets";

const settings = (patch: Partial<PackageSettings>): PackageSettings => ({ ...DEFAULT_PACKAGE_SETTINGS, ...patch });
const file = (pkg: ShaderPackage, name: string): string => {
  const found = pkg.files.find((f) => f.name === name);
  assert.ok(found, `${pkg.mode}: missing ${name}`);
  return found.content;
};

/** Every <script> body and .js file must at least parse. */
function assertScriptsParse(pkg: ShaderPackage): void {
  for (const f of pkg.files) {
    if (f.name.endsWith(".js")) new vm.Script(f.content, { filename: f.name });
    if (f.name.endsWith(".html")) {
      for (const match of f.content.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(match[1] ?? "", { filename: f.name });
    }
  }
}

const selectorsOf = (css: string): string[] =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((rule) => rule.split("{")[0]?.trim() ?? "")
    .filter(Boolean);

test("each mode produces its files and parsable scripts", () => {
  const expected = {
    custom: ["all-in-one.html", "index.html", "style.css", "shader.js", "react/ShaderBackground.tsx", "shader.frag", "project.json", "README.md"],
    website: ["snippet.html", "styles.css", "script.js", "demo.html", "README.md"],
    background: ["snippet.html", "background.css", "background.js", "demo.html", "README.md"],
  };
  for (const { id } of PACKAGE_MODES) {
    const pkg = buildShaderPackage(DEFAULT_PROJECT, null, settings({ mode: id }));
    assert.deepEqual(pkg.files.map((f) => f.name), expected[id]);
    assertScriptsParse(pkg);
  }
});

test("every preset exports parsable website and background scripts", () => {
  for (const preset of SHADER_PRESETS) {
    const project = normalizeProject((preset as { project?: unknown }).project ?? preset);
    for (const mode of ["website", "background"] as const) assertScriptsParse(buildShaderPackage(project, null, settings({ mode })));
  }
});

test("website CSS is scoped to its own class and the chosen tag is used", () => {
  for (const tag of ROOT_TAGS) {
    const pkg = buildShaderPackage(DEFAULT_PROJECT, null, settings({ mode: "website", tag, websiteClass: "My Block!" }));
    assert.equal(pkg.className, "my-block");
    assert.match(file(pkg, "snippet.html"), new RegExp(`<${tag} class="my-block" data-ps-shader="my-block">`));
    for (const selector of selectorsOf(file(pkg, "styles.css"))) assert.ok(selector.startsWith(".my-block"), selector);
    assert.ok(!file(pkg, "snippet.html").includes(`<${tag} aria-hidden`), "content must stay readable to screen readers");
  }
});

test("custom file names are cleaned and used everywhere", () => {
  const pkg = buildShaderPackage(
    DEFAULT_PROJECT,
    null,
    settings({ mode: "website", files: { ...DEFAULT_PACKAGE_SETTINGS.files, website: { html: "../demo.html", css: "my theme.scss", js: "hero" } } }),
  );
  assert.deepEqual(pkg.fileNames, { html: "snippet.html", css: "my-theme.css", js: "hero.js" });
  const snippet = file(pkg, "snippet.html");
  assert.ok(snippet.includes('href="my-theme.css"') && snippet.includes('src="hero.js"'));
  assert.ok(file(pkg, "README.md").includes("hero.js"));
  assert.ok(file(pkg, "hero.js").includes("hero.js"));
});

test("background layer is out of the layout and lets clicks through", () => {
  const pkg = buildShaderPackage(DEFAULT_PROJECT, null, settings({ mode: "background", hostSelector: "#pricing .inner", dim: 30, opacity: 60 }));
  const css = file(pkg, "background.css");
  assert.match(css, /position: absolute !important;/);
  assert.match(css, /pointer-events: none !important;/);
  assert.match(css, /:where\(#pricing \.inner\) \{/);
  assert.match(css, /opacity: 0\.6;/);
  assert.match(css, /rgba\(0, 0, 0, 0\.3\)/);
  assert.equal(pkg.selectorRejected, false);
  for (const selector of selectorsOf(css)) assert.ok(selector.includes(pkg.className) || selector === ":where(#pricing .inner)", selector);
});

test("an unsafe section selector never reaches the stylesheet", () => {
  for (const bad of ["a{color:red}", ".x /* y", "a;b", ".x[", ".x)", '[data-a="', "div,", "<style>", "@media"]) {
    assert.equal(cleanSelector(bad), "", bad);
    const pkg = buildShaderPackage(DEFAULT_PROJECT, null, settings({ mode: "background", hostSelector: bad }));
    assert.equal(pkg.selectorRejected, true, bad);
    assert.ok(!file(pkg, "background.css").includes(bad), bad);
  }
  for (const good of [".hero", "#pricing > div:first-child", 'section[data-id="a"]', "header, .banner"]) assert.equal(cleanSelector(good), good);
});

test("options reach the runtime", () => {
  const custom = buildShaderPackage(DEFAULT_PROJECT, null, settings({ pointer: false, quality: "Low", content: false }));
  assert.match(file(custom, "shader.js"), /const OPTIONS = \{"maxDpr":1,"pointer":false\};/);
  assert.ok(!file(custom, "index.html").includes("<main"));
  assert.match(file(custom, "react/ShaderBackground.tsx"), /const OPTIONS: RuntimeOptions = \{"maxDpr":1,"pointer":false\};/);
  const background = buildShaderPackage(DEFAULT_PROJECT, null, settings({ mode: "background", pointer: false, quality: "Medium" }));
  assert.match(file(background, "background.js"), /maxDpr: 1\.25, pointer: false/);
});

test("names and text cannot break out of comments or markup", () => {
  const project = cloneProject(DEFAULT_PROJECT);
  project.name = "evil */ --> <script>alert(1)</script>";
  for (const { id } of PACKAGE_MODES) {
    const pkg = buildShaderPackage(project, null, settings({ mode: id, heading: "<img src=x>" }));
    assertScriptsParse(pkg);
    for (const f of pkg.files) {
      if (!f.name.endsWith(".html")) continue;
      assert.ok(!f.content.includes("<img src=x>"), f.name);
      assert.ok(!/<(title|h1|h2)>[^<]*<script>/.test(f.content), f.name);
    }
  }
});

test("clean-up helpers always return something usable", () => {
  assert.equal(cleanClassName("123 !!", "ps-x"), "ps-x");
  assert.equal(cleanClassName("  Hero--Card__", "ps-x"), "hero--card");
  assert.equal(cleanFileName("", "css", "styles.css"), "styles.css");
  assert.equal(cleanFileName("..", "js", "script.js"), "script.js");
});
