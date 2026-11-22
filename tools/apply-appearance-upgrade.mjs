#!/usr/bin/env node
/**
 * Applies the Particle Appearance Engine upgrade to the existing source files.
 *
 * Run it once from the repository root, after copying the new files from the zip:
 *
 *     node tools/apply-appearance-upgrade.mjs          # apply
 *     node tools/apply-appearance-upgrade.mjs --check  # only check that every edit point is found
 *
 * It changes 5 files with small, targeted edits:
 *   src/studio2d/types.ts         appearance settings in the studio model (optional field, old projects still load)
 *   src/studio2d/exportStudio.ts  code export uses the same engine as the preview
 *   src/particleEngine.ts         live preview draws particles through the engine when it is switched on
 *   src/App.tsx                   new "Appear" tab + the image looks in the Presets list
 *   src/generators.ts             two new formations: "Dust Shell" and "Ring Shell" (spheres for the image looks)
 *
 * Safe to re-run: files that already contain the upgrade are skipped. Nothing is written unless every
 * edit in every file can be applied, so a failed run never leaves a half-patched project.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const checkOnly = process.argv.includes("--check");

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Anchor text -> regex that ignores differences in indentation and line endings. */
const flex = (text) => new RegExp(text.trim().split(/\s+/).map(escapeRegExp).join("\\s+"), "g");

const NEW_GENERATORS = `    case "Dust Shell": {
      // Random points on the surface of a sphere seen from the front: a shell of dust with a bright limb.
      const shellRadius = Math.min(radiusX, radiusY);
      const shellZ = seeded(item * 5 + 1) * 2 - 1;
      const shellAngle = seeded(item * 5 + 2) * Math.PI * 2;
      const shellRing = Math.sqrt(Math.max(0, 1 - shellZ * shellZ));
      const shellThickness = 0.94 + seeded(item * 5 + 3) * 0.07;
      return {
        x: centerX + Math.cos(shellAngle) * shellRing * shellThickness * shellRadius,
        y: centerY + Math.sin(shellAngle) * shellRing * shellThickness * shellRadius,
        depth: Math.max(0.35, Math.min(1.25, 0.62 + (shellZ + 1) * 0.22)),
      };
    }
    case "Ring Shell": {
      // Rows of points on the front of a sphere (latitude lines). Points are spaced evenly in angle,
      // so the rim is denser and brighter, like a sphere drawn with lines of dots.
      const ringRadius = Math.min(radiusX, radiusY);
      const rows = Math.max(18, Math.round(Math.sqrt(total) * 0.62));
      let weightSum = 0;
      for (let row = 0; row < rows; row += 1) {
        const rowY = (row + 0.5) / rows * 2 - 1;
        weightSum += Math.sqrt(Math.max(0.03, 1 - rowY * rowY));
      }
      let used = 0;
      let rowIndex = rows - 1;
      let within = 0;
      let rowCount = 1;
      for (let row = 0; row < rows; row += 1) {
        const rowY = (row + 0.5) / rows * 2 - 1;
        const rowPoints = total * Math.sqrt(Math.max(0.03, 1 - rowY * rowY)) / weightSum;
        if (item < used + rowPoints || row === rows - 1) {
          rowIndex = row;
          within = Math.max(0, item - used);
          rowCount = Math.max(1, rowPoints);
          break;
        }
        used += rowPoints;
      }
      const latitude = (rowIndex + 0.5) / rows * 2 - 1;
      const latitudeRing = Math.sqrt(Math.max(0, 1 - latitude * latitude));
      const theta = ((within + 0.5) / rowCount - 0.5) * Math.PI;
      return {
        x: centerX + Math.sin(theta) * latitudeRing * ringRadius,
        y: centerY + latitude * ringRadius,
        depth: Math.max(0.35, Math.min(1.25, 0.62 + Math.cos(theta) * latitudeRing * 0.45)),
      };
    }
`;

/**
 * Each edit is { find } (whitespace-tolerant text) or { re } (regular expression), plus
 * replace: (match) => string. Every edit must match exactly once.
 */
const FILES = [
  {
    path: "src/studio2d/types.ts",
    marker: "appearanceTypes",
    edits: [
      {
        label: "import",
        find: 'import { LOCK_STYLE_NAMES, type LockStyle } from "./catalogs";',
        replace: (m) => `${m}\nimport {\n  defaultAppearance, normalizeAppearance, patchAppearance,\n  type AppearancePatch, type AppearanceSettings,\n} from "./appearanceTypes";`,
      },
      {
        label: "Studio2DSettings.appearance",
        find: "backdrop: BackdropSettings; }",
        replace: () => "backdrop: BackdropSettings;\n  /** Particle Appearance Engine (optional: older projects have none, which means off). */\n  appearance?: AppearanceSettings;\n}",
      },
      {
        label: "Studio2DPatch.appearance",
        find: "backdrop?: Partial<BackdropSettings>; };",
        replace: () => "backdrop?: Partial<BackdropSettings>;\n  appearance?: AppearancePatch;\n};",
      },
      {
        label: "defaultStudio2D",
        find: "parallax: 0.5, }, }; }",
        replace: () => "parallax: 0.5,\n    },\n    appearance: defaultAppearance(),\n  };\n}",
      },
      {
        label: "normalizeStudio2D",
        find: "parallax: num(bd.parallax, 0, 1, b.backdrop.parallax), }, }; }",
        replace: () => "parallax: num(bd.parallax, 0, 1, b.backdrop.parallax),\n    },\n    appearance: normalizeAppearance(v.appearance, b.appearance),\n  };\n}",
      },
      {
        label: "patchStudio2D",
        find: "backdrop: { ...current.backdrop, ...patch.backdrop },",
        replace: (m) => `${m}\n      appearance: patchAppearance(current.appearance, patch.appearance),`,
      },
    ],
  },
  {
    path: "src/studio2d/exportStudio.ts",
    marker: "addAppearanceToExport",
    edits: [
      {
        label: "import",
        find: 'import { createStudio2DRuntime } from "./runtime";',
        replace: (m) => `${m}\nimport { addAppearanceToExport } from "./appearanceExport";`,
      },
      {
        label: "usesStudio2D",
        find: "backdrop.grain > 0;",
        replace: () => "backdrop.grain > 0 ||\n    studio.appearance?.enabled === true;",
      },
      {
        label: "export hook",
        find: "const standaloneHtml = base.standaloneHtml.replace(base.javascript, () => js);",
        replace: (m) => `js = addAppearanceToExport(js, studio.appearance?.enabled === true);\n    ${m}`,
      },
    ],
  },
  {
    path: "src/particleEngine.ts",
    marker: "createAppearanceRuntime",
    edits: [
      {
        label: "import",
        find: 'import { DEFAULT_STUDIO2D, type Studio2DSettings } from "./studio2d/types";',
        replace: (m) => `${m}\nimport { createAppearanceRuntime } from "./studio2d/appearance";`,
      },
      {
        label: "runtime instance",
        find: "const studio2d = createStudio2DRuntime();",
        replace: (m) => `${m}\n  const appearance = createAppearanceRuntime();`,
      },
      {
        label: "DrawFlags",
        find: "interface DrawFlags {",
        replace: (m) => `${m}\n  appearance: boolean;`,
      },
      {
        label: "drawParticle index",
        find: "flags: DrawFlags, ) => {",
        replace: () => "flags: DrawFlags,\n    index = 0,\n  ) => {",
      },
      {
        label: "skip legacy sprite when appearance is on",
        find: "let sprite = spriteCache.get(key); if (!sprite) { if (spriteCache.size >= maximumCachedSprites) {",
        replace: () =>
          "let sprite = (flags.appearance ? undefined : spriteCache.get(key)) as HTMLCanvasElement;\n" +
          "    if (!sprite && !flags.appearance) {\n" +
          "      if (spriteCache.size >= maximumCachedSprites) {",
      },
      {
        label: "draw through the appearance engine",
        find: "if (flags.bokeh > 0 && particle.seed < flags.bokeh) {",
        replace: (m) =>
          "if (flags.appearance) {\n" +
          "      appearance.draw(\n" +
          "        context, index, particle.x, particle.y, particle.vx, particle.vy, Math.min(1, base), spriteColor,\n" +
          "        settings.size * pulse * energyBoost, flags.bokeh > 0 && particle.seed < flags.bokeh,\n" +
          "      );\n" +
          `    } else ${m}`,
      },
      {
        label: "frame start",
        find: "studio2d.setPointer(pointer.x, pointer.y, pointer.active);",
        replace: (m) =>
          `${m}\n` +
          "    const appearanceConfig = settings.studio?.appearance;\n" +
          "    const appearanceOn = appearanceConfig?.enabled === true;\n" +
          "    const appearanceScale = context.getTransform().a || 1;\n" +
          "    appearance.begin(\n" +
          "      appearanceOn ? appearanceConfig : null, context.canvas.width / appearanceScale, context.canvas.height / appearanceScale,\n" +
          "      appearanceScale, time, studio2d.formation(), pointer.x, pointer.y, pointer.active, particles.length,\n" +
          "    );",
      },
      {
        label: "draw flags",
        find: "lock: lockOn,",
        replace: (m) => `${m}\n        appearance: appearanceOn,`,
      },
      {
        label: "particle loop",
        re: /for \(const particle of particles\) drawParticle\(particle, settings, ([^;]*?), time, flags\);/g,
        replace: (_m, alphaExpression) =>
          "for (let particleIndex = 0; particleIndex < particles.length; particleIndex += 1) {\n" +
          `        drawParticle(particles[particleIndex], settings, ${alphaExpression}, time, flags, particleIndex);\n` +
          "      }\n" +
          "      if (appearanceOn) appearance.end(context);",
      },
    ],
  },
  {
    path: "src/App.tsx",
    marker: "AppearancePanel",
    edits: [
      {
        label: "imports",
        re: /import \{[^}]*\} from "\.\/studio2d\/panels";/g,
        replace: (m) => `${m}\nimport { AppearancePanel } from "./studio2d/appearancePanel";\nimport { appearanceLooks } from "./studio2d/appearancePresets";`,
      },
      {
        label: "SectionId",
        find: '| "light" | "fx"',
        replace: () => '| "light" | "fx" | "appearance"',
      },
      {
        label: "preset list",
        re: /\.\.\.studio2dPresets as StudioPreset\[\]\]/g,
        replace: () => "...studio2dPresets as StudioPreset[], ...appearanceLooks as StudioPreset[]]",
      },
      {
        label: "tab",
        re: /\{ id: "fx", label: "FX", icon: "[^"]*", hint: "[^"]*" \},/g,
        replace: (m) => `${m}\n  { id: "appearance", label: "Appear", icon: "✹", hint: "Particle quality & light" },`,
      },
      {
        label: "panel",
        find: 'case "physics":',
        replace: (m) =>
          'case "appearance":\n' +
          "        return (\n" +
          "          <AppearancePanel\n" +
          "            studio={studio}\n" +
          "            onPatch={updateStudio}\n" +
          "            looks={appearanceLooks.map((look) => ({ name: look.name, tag: look.tag, color: look.color, accent: look.accent }))}\n" +
          "            onLook={applyPreset}\n" +
          "          />\n" +
          "        );\n" +
          `      ${m}`,
      },
    ],
  },
  {
    path: "src/generators.ts",
    marker: '"Dust Shell"',
    edits: [
      {
        label: "generator list",
        find: '"Wormhole", "Crystal Formation", "Atomic Structure", "Fluid Sculpture",',
        replace: (m) => `${m}\n      "Dust Shell", "Ring Shell",`,
      },
      {
        label: "generator cases",
        find: "default: return point((seeded(item * 2) - 0.5) * 2, (seeded(item * 2 + 1) - 0.5) * 2);",
        replace: (m) => `${NEW_GENERATORS}    ${m.replace("default: return", "default:\n      return")}`,
      },
    ],
  },
];

const NEW_FILES = [
  "src/studio2d/appearance.ts",
  "src/studio2d/appearanceTypes.ts",
  "src/studio2d/appearancePresets.ts",
  "src/studio2d/appearancePanel.tsx",
  "src/studio2d/appearance.css",
  "src/studio2d/appearanceExport.ts",
];

function fail(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

if (!existsSync(join(root, "src"))) fail("Run this from the repository root (the folder that contains src/).");
const missingNew = NEW_FILES.filter((file) => !existsSync(join(root, file)));
if (missingNew.length > 0) fail(`Copy the new files from the zip first. Missing:\n  ${missingNew.join("\n  ")}`);

const results = [];
const pending = [];
const problems = [];

for (const file of FILES) {
  const full = join(root, file.path);
  if (!existsSync(full)) {
    problems.push(`${file.path}: file not found`);
    continue;
  }
  const original = readFileSync(full, "utf8");
  if (original.includes(file.marker)) {
    results.push(`• ${file.path}: already upgraded, skipped`);
    continue;
  }
  const crlf = original.includes("\r\n");
  let text = original;
  let ok = true;
  for (const edit of file.edits) {
    const pattern = edit.re ?? flex(edit.find);
    pattern.lastIndex = 0;
    const matches = [...text.matchAll(pattern)];
    if (matches.length !== 1) {
      ok = false;
      problems.push(`${file.path}: "${edit.label}" matched ${matches.length} time(s), expected exactly 1`);
      continue;
    }
    const match = matches[0];
    let replacement = edit.replace(...match);
    if (crlf) replacement = replacement.replace(/\r?\n/g, "\r\n");
    text = text.slice(0, match.index) + replacement + text.slice(match.index + match[0].length);
  }
  if (ok) {
    pending.push({ full, text });
    results.push(`✓ ${file.path}: ${file.edits.length} edits`);
  }
}

if (problems.length > 0) {
  fail(
    "Nothing was changed. Some edit points were not found (the file may have changed since this upgrade was prepared):\n  - " +
      problems.join("\n  - "),
  );
}

if (!checkOnly) for (const { full, text } of pending) writeFileSync(full, text);
console.log(results.join("\n"));
console.log(checkOnly ? "\nCheck passed: every edit point was found. Run again without --check to apply.\n" : "\nDone. Now run: npm run build  (or npm run dev)\n");
