import { build } from "esbuild";

/**
 * Bundles the Image Particle Studio player (src/imageParticleStudio/export/playerEntry.ts) into one minified IIFE that
 * assigns its API to the global `__ips`. Vite serves it as the "virtual:image-studio-runtime" module and the tests call the
 * same function, so the app ships exactly the bytes the tests exercise. Paths are relative to the project root (where vite and the npm scripts run).
 */
export async function buildImageStudioRuntime(): Promise<string> {
  const result = await build({
    entryPoints: ["src/imageParticleStudio/export/playerEntry.ts"],
    bundle: true,
    format: "iife",
    globalName: "__ips",
    platform: "browser",
    target: "es2020",
    minify: true,
    legalComments: "none",
    write: false,
  });
  return result.outputFiles[0].text;
}
