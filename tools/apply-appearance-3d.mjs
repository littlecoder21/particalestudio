#!/usr/bin/env node
/**
 * Wires the 3D Appearance engine into the existing source files.
 *
 *   node tools/apply-appearance-3d.mjs            apply the edits (run from the repo root)
 *   node tools/apply-appearance-3d.mjs --dry-run  show what would change, write nothing
 *
 * Every edit is anchored on an exact, unique line of the current code, so it keeps any other local changes you
 * made to these files. It is safe to run twice: edits that are already in place are skipped. If an anchor cannot
 * be found, nothing is written for that file and the manual edit is printed instead.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv.find((a) => a.startsWith("--root="))?.slice(7) ?? process.cwd());
const dry = process.argv.includes("--dry-run");

/**
 * op kinds:
 *   after  / before : insert `lines` after / before the single line whose trimmed text equals `match`
 *   rename          : replace the single line whose trimmed text equals `match` with `lines` (indent is kept)
 *   sub             : replace the exact text `match` (it must occur once) with `lines[0]`
 * `done` is text that is present once the edit has been applied (used to skip repeated runs).
 */
const EDITS = {
  "src/studio3d/types.ts": [
    { op: "after", match: "autoNormalize: boolean;", done: "appearance?: import(", lines: ["/** Particle Appearance engine (optional; absent = classic rendering). */", 'appearance?: import("./appearance/types").Appearance3D;'] },
  ],
  "src/studio3d/project.ts": [
    { op: "after", match: 'import { applyBeamExtras, makeLightBeam } from "./lightBeams";', done: "normalizeAppearance3D", lines: ['import { normalizeAppearance3D } from "./appearance/types";'] },
    { op: "after", match: 'vignette: n(raw.vignette, L.vignette, 0, 1), autoNormalize: typeof raw.autoNormalize === "boolean" ? raw.autoNormalize : L.autoNormalize,', done: "raw.appearance", lines: ["...(isObj(raw.appearance) ? { appearance: normalizeAppearance3D(raw.appearance) } : L.appearance ? { appearance: L.appearance } : {}),"] },
  ],
  "src/studio3d/renderer.ts": [
    { op: "after", match: 'import { createLightBeamFrame, updateLightBeamFrame } from "./lightBeams";', done: "./appearance/shader", lines: ['import { APPEARANCE_FRAG, APPEARANCE_VERT } from "./appearance/shader";', 'import { AppearanceUniforms } from "./appearance/uniforms";'] },
    { op: "rename", match: "export const VERT = `#version 300 es", done: "VERT_CLASSIC", lines: ["export const VERT_CLASSIC = `#version 300 es"] },
    { op: "rename", match: "export const FRAG = `#version 300 es", done: "FRAG_CLASSIC", lines: ["export const FRAG_CLASSIC = `#version 300 es"] },
    { op: "before", match: "const FS_VERT = `#version 300 es", done: "= APPEARANCE_VERT", lines: ["/** The shaders every renderer uses: the original particle shader plus the Appearance engine (see ./appearance/shader.ts). */", "export const VERT = APPEARANCE_VERT;", "export const FRAG = APPEARANCE_FRAG;"] },
    { op: "after", match: "private beamFrame = createLightBeamFrame();", done: "new AppearanceUniforms()", lines: ["private appearance = new AppearanceUniforms();"] },
    { op: "sub", match: '"uBeamSideA", "uBeamSideB"]);', done: '"uBeamSideB", "uAp"]', lines: ['"uBeamSideA", "uBeamSideB", "uAp"]);'] },
    { op: "sub", match: "gl.uniform4fv(U.uBeamSideB, this.beamFrame.sideB);", done: "U.uAp", lines: ["gl.uniform4fv(U.uBeamSideB, this.beamFrame.sideB); gl.uniform4fv(U.uAp, this.appearance.update(look.appearance));"] },
  ],
  "src/studio3d/engine/threeParticleRenderer.js": [
    { op: "after", match: 'import { createLightBeamFrame, updateLightBeamFrame } from "../lightBeams";', done: "../appearance/uniforms", lines: ['import { AppearanceUniforms } from "../appearance/uniforms";'] },
    { op: "after", match: "this.beamFrame = createLightBeamFrame();", done: "new AppearanceUniforms()", lines: ["this.appearanceUniforms = new AppearanceUniforms();"] },
    { op: "after", match: "uBeamSideB: { value: this.beamFrame.sideB },", done: "uAp: {", lines: ["uAp: { value: this.appearanceUniforms.data },"] },
    { op: "after", match: "uniforms.uBeamSideB.value = this.beamFrame.sideB;", done: "uniforms.uAp.value", lines: ["uniforms.uAp.value = this.appearanceUniforms.update(look.appearance);"] },
  ],
  "src/studio3d/exportRuntime.js": [
    { op: "after", match: 'import { createLightBeamFrame, updateLightBeamFrame } from "./lightBeams";', done: "./appearance/uniforms", lines: ['import { AppearanceUniforms } from "./appearance/uniforms";'] },
    { op: "after", match: "this.beamFrame = createLightBeamFrame();", done: "new AppearanceUniforms()", lines: ["this.appearanceUniforms = new AppearanceUniforms();"] },
    { op: "after", match: "uBeamSideB: { value: this.beamFrame.sideB },", done: "uAp: {", lines: ["uAp: { value: this.appearanceUniforms.data },"] },
    { op: "after", match: "uniforms.uBeamSideB.value = this.beamFrame.sideB;", done: "uniforms.uAp.value", lines: ["uniforms.uAp.value = this.appearanceUniforms.update(look.appearance);"] },
  ],
  "src/studio3d/Studio3D.tsx": [
    { op: "after", match: 'import { GradientEditor, Range, Section, Segmented, Select, TextField, Toggle, Vec3Input } from "./controls3d";', done: "Appearance3DPanel", lines: [
      'import { Appearance3DPanel } from "./appearance/Appearance3DPanel";',
      'import { patchAppearance3D, type Appearance3D } from "./appearance/types";',
      'import type { AppearanceLook3D } from "./appearance/presets";',
    ] },
    { op: "sub", match: '| "look" | "camera" |', done: '"appear"', lines: ['| "look" | "appear" | "camera" |'] },
    { op: "sub", match: '{ id: "look", label: "Look" }, ', done: 'id: "appear"', lines: ['{ id: "look", label: "Look" }, { id: "appear", label: "Appear" }, '] },
    { op: "sub", match: "const next = projectFromGenerator(id, projRef.current);", done: "const keep = projRef.current.look.appearance", lines: ["const next = projectFromGenerator(id, projRef.current); const keep = projRef.current.look.appearance; if (keep) next.look = { ...next.look, appearance: keep };"] },
    { op: "after", match: "const setLook = (patch: Partial<Look>) => upd((p) => ({ ...p, look: { ...p.look, ...patch } }));", done: "const setAppearance", lines: [
      "const setAppearance = (next: Appearance3D) => setLook({ appearance: next });",
      "const applyScene = (scene: AppearanceLook3D) => {",
      "  choosePreset(scene.generator);",
      "  upd((p) => ({ ...p, look: { ...p.look, ...scene.look, appearance: patchAppearance3D(undefined, { ...scene.appearance, enabled: true }) } }));",
      "};",
    ] },
    { op: "before", match: "const body = { presets, shape, dust: beamPanel, interact, text: textPanel, motion, look, camera, timeline, export: exportPanel }[tab];", done: "const appear =", lines: ["const appear = <Appearance3DPanel look={project.look} onAppearance={setAppearance} onScene={applyScene} />;"] },
    { op: "sub", match: "motion, look, camera, timeline, export: exportPanel }[tab];", done: "look, appear, camera", lines: ["motion, look, appear, camera, timeline, export: exportPanel }[tab];"] },
  ],
};

const count = (text, needle) => text.split(needle).length - 1;
let failed = 0, changedFiles = 0;

for (const [rel, edits] of Object.entries(EDITS)) {
  const path = join(root, rel);
  if (!existsSync(path)) { console.error(`✗ ${rel}: file not found (run this from the repo root, or pass --root=<path>)`); failed++; continue; }
  const original = readFileSync(path, "utf8");
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  let lines = original.split(/\r?\n/);
  const notes = [];
  let ok = true;

  for (const edit of edits) {
    if (lines.join("\n").includes(edit.done)) { notes.push(`  · already applied: ${edit.match.slice(0, 64)}`); continue; }
    if (edit.op === "sub") {
      const text = lines.join("\n");
      if (count(text, edit.match) !== 1) { ok = false; notes.push(`  ✗ expected exactly one occurrence of: ${edit.match}`); continue; }
      lines = text.replace(edit.match, () => edit.lines[0]).split("\n");
      notes.push(`  ✓ ${edit.match.slice(0, 64)}`);
      continue;
    }
    const hits = lines.map((line, i) => (line.trim() === edit.match ? i : -1)).filter((i) => i >= 0);
    if (hits.length !== 1) { ok = false; notes.push(`  ✗ expected exactly one line equal to: ${edit.match}  (found ${hits.length})`); continue; }
    const at = hits[0], indent = lines[at].match(/^\s*/)[0];
    const add = edit.lines.map((line) => (edit.op === "rename" || line === "" ? line : indent + line));
    if (edit.op === "rename") lines.splice(at, 1, ...edit.lines.map((line) => indent + line.trimStart()));
    else if (edit.op === "after") lines.splice(at + 1, 0, ...add);
    else lines.splice(at, 0, ...add);
    notes.push(`  ✓ ${edit.match.slice(0, 64)}`);
  }

  console.log(`${ok ? "•" : "✗"} ${rel}`);
  for (const note of notes) console.log(note);
  if (!ok) { failed++; continue; }
  const next = lines.join(eol);
  if (next !== original) { changedFiles++; if (!dry) writeFileSync(path, next); }
}

if (failed) {
  console.error(`\n${failed} file(s) were not changed because an anchor line did not match (your copy differs from the one this script was written for).`);
  console.error("Open APPEARANCE-3D-MANUAL.md and make those edits by hand; each one is a single line.");
  process.exit(1);
}
console.log(dry ? `\nDry run: ${changedFiles} file(s) would change.` : `\nDone: ${changedFiles} file(s) updated. Run the build (npm run build) to type-check.`);
