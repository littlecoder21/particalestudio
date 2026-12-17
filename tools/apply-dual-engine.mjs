#!/usr/bin/env node
/**
 * Applies the dual-engine upgrade to the existing studio files.
 *
 *     node tools/apply-dual-engine.mjs            # patch the repo in the current directory
 *     node tools/apply-dual-engine.mjs --check    # report what would change, write nothing
 *     node tools/apply-dual-engine.mjs --root ../particalestudio
 *
 * Every edit is an exact-text replacement listed in tools/dual-engine.patches.json. The script is
 *   • all-or-nothing: if any anchor is missing or ambiguous NOTHING is written and the failing edits are listed;
 *   • idempotent: edits that are already applied are detected and skipped, so it is safe to run twice;
 *   • line-ending aware: CRLF files are matched as LF and written back as CRLF.
 * The new files (src/studio3d/render/*, src/studio3d/export/lite2d/*) are plain additions and need no patching.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const check = args.includes("--check");
const rootArg = args.indexOf("--root");
const root = resolve(rootArg >= 0 ? args[rootArg + 1] : process.cwd());
const patches = JSON.parse(readFileSync(join(here, "dual-engine.patches.json"), "utf8"));

const count = (text, needle) => { let n = 0, i = 0; while ((i = text.indexOf(needle, i)) !== -1) { n++; i += needle.length; } return n; };
const results = [], outputs = [];
let failed = 0;

for (const entry of patches) {
  const path = join(root, entry.file);
  if (!existsSync(path)) { results.push({ file: entry.file, name: "(file)", state: "missing" }); failed++; continue; }
  const raw = readFileSync(path, "utf8"), crlf = raw.includes("\r\n");
  let text = raw.replace(/\r\n/g, "\n"), changed = false;
  for (const ed of entry.edits) {
    if (ed.start !== undefined) { // region: replace everything from `start` up to (not including) `end`
      const a = text.indexOf(ed.start), b = text.indexOf(ed.end);
      if (a === -1 && text.includes(ed.replace.trim().split("\n")[0])) { results.push({ file: entry.file, name: ed.name, state: "already applied" }); continue; }
      if (a === -1 || b === -1 || b <= a || count(text, ed.start) !== 1) { results.push({ file: entry.file, name: ed.name, state: "anchor not found", detail: "region markers" }); failed++; continue; }
      text = text.slice(0, a) + ed.replace + text.slice(b); changed = true; results.push({ file: entry.file, name: ed.name, state: "will apply" }); continue;
    }
    const hits = count(text, ed.find);
    if (ed.replace !== "" && text.includes(ed.replace)) results.push({ file: entry.file, name: ed.name, state: "already applied" });
    else if (hits === 1) { text = text.replace(ed.find, () => ed.replace); changed = true; results.push({ file: entry.file, name: ed.name, state: "will apply" }); }
    else if (hits === 0 && ed.replace === "") results.push({ file: entry.file, name: ed.name, state: "already applied" });
    else { results.push({ file: entry.file, name: ed.name, state: hits === 0 ? "anchor not found" : `anchor ambiguous (${hits} matches)` }); failed++; }
  }
  if (changed) outputs.push({ path, text: crlf ? text.replace(/\n/g, "\r\n") : text });
}

for (const r of results) console.log(`${r.state === "will apply" ? "+" : r.state === "already applied" ? "=" : "!"} ${r.file}  ${r.name}  [${r.state}]`);
const newFiles = ["src/studio3d/render/settings.ts", "src/studio3d/render/useRenderEngine.ts", "src/studio3d/export/lite2d/lite2dExport.ts"].filter((f) => !existsSync(join(root, f)));
if (newFiles.length) { console.error(`\nMissing new files (copy the zip contents into the repo first): ${newFiles.join(", ")}`); failed++; }
if (failed) { console.error(`\n${failed} problem(s). Nothing was written.`); process.exit(1); }
if (check) { console.log(`\nCheck passed: ${outputs.length} file(s) would change.`); process.exit(0); }
for (const o of outputs) writeFileSync(o.path, o.text);
console.log(`\nDone: ${outputs.length} file(s) updated. Now run:  npm run build   and   npm run test:3d`);
