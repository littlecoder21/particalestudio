// Run once from the repo root: node tools/apply-lean-export.mjs
import { readFileSync, writeFileSync } from "node:fs";
const file = "src/imageParticleStudio/ui/ExportDialog.tsx";
let s = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
if (s.includes("buildLeanExport")) { console.log("Already applied."); process.exit(0); }
const swap = (from, to) => {
  if (!s.includes(from)) throw new Error("Not found in ExportDialog: " + from);
  s = s.replace(from, () => to);
};
swap('import { safeFileName }', 'import { buildLeanExport } from "../export/lean";\nimport { safeFileName }');
swap('type Format = "html"', 'type Format = "lean" | "html"');
swap('  { id: "html",', '  { id: "lean", title: "Lean embed (ZIP)", note: "HTML, CSS, JS for one layer. Transparent, no interaction.", group: "web" },\n  { id: "html",');
swap('        case "html":', `        case "lean": {
          setProgress({ done: 0, total: 1, label: "Baking particles" });
          const zip = await buildZip(await buildLeanExport(prepared, title));
          downloadBlob(new Blob([zip as BlobPart], { type: "application/zip" }), safeFileName(\`\${title} lean\`, "zip"));
          break;
        }
        case "html":`);
writeFileSync(file, s);
console.log("Lean export added.");
