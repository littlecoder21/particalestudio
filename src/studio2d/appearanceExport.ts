import { createAppearanceRuntime } from "./appearance";

/**
 * Adds the Particle Appearance Engine to a generated code export.
 *
 * It runs after the Studio 2D export patches, so it only has to hook the particle draw call, the
 * frame start / end and the runtime itself. The exported file embeds the very same
 * `createAppearanceRuntime` function the live preview uses, so both look identical.
 *
 * If an expected anchor is missing (the export template changed) the original code is returned
 * untouched, so an export never breaks; the particles are then simply drawn the classic way.
 */
export function addAppearanceToExport(js: string, appearanceEnabled: boolean): string {
  if (!appearanceEnabled) return js;

  const edits: Array<[string, string]> = [
    [
      "const getGeneratorPoint = ",
      `const APP = (${createAppearanceRuntime.toString()})();\nconst getGeneratorPoint = `,
    ],
    [
      "function drawParticle(particle, motionEnabled) {",
      "function drawParticle(particle, motionEnabled, particleIndex) {",
    ],
    [
      "const sprite = getSprite(color, size);",
      "const sprite = APP.active() ? null : getSprite(color, size);",
    ],
    [
      "  if (sprite) {",
      "  if (APP.active()) {\n" +
        "    APP.draw(context, particleIndex, particle.x, particle.y, particle.vx, particle.vy, context.globalAlpha, color, CONFIG.size * pulse * (1 + 0.5 * (particle.energy || 0)), S2D.bokeh() > 0 && particle.seed < S2D.bokeh());\n" +
        "  } else if (sprite) {",
    ],
    [
      "      drawParticle(particle, motionEnabled);",
      "      drawParticle(particle, motionEnabled, index);",
    ],
    [
      "  S2D.drawGlints(context);",
      "  APP.end(context);\n  S2D.drawGlints(context);",
    ],
    [
      "  S2D.setPointer(pointer.x, pointer.y, pointer.active);",
      "  S2D.setPointer(pointer.x, pointer.y, pointer.active);\n" +
        "  APP.begin(CONFIG.studio.appearance, width, height, dpr, time, S2D.formation(), pointer.x, pointer.y, pointer.active, particles.length);",
    ],
  ];

  let out = js;
  for (const [find, replacement] of edits) {
    const first = out.indexOf(find);
    if (first === -1 || out.indexOf(find, first + find.length) !== -1) return js;
    out = out.slice(0, first) + replacement + out.slice(first + find.length);
  }
  return out;
}
