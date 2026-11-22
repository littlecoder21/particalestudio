# Particle Appearance Engine for the 2D studio

Upgrades the 2D particle system so particles can be drawn like the reference images (dust figure, glittering silk,
glowing spheres, star field). The engine only changes **how particles are drawn**. Positions, shapes, physics,
shape lock and pointer behaviour are untouched, and it is **off by default**, so existing projects look exactly as before.

## Install (2 minutes)

1. Unzip, then copy the `src` and `tools` folders into the repo root (they merge with yours). This adds `src/studio2d/appearance*` and `tools/apply-appearance-upgrade.mjs`.
2. From the repo root run:

       node tools/apply-appearance-upgrade.mjs --check   # optional: confirms every edit point is found
       node tools/apply-appearance-upgrade.mjs

   It makes small edits to 5 existing files (nothing is written unless all edits can be applied; safe to re-run):
   `src/studio2d/types.ts`, `src/studio2d/exportStudio.ts`, `src/particleEngine.ts`, `src/App.tsx`, `src/generators.ts`.
3. `npm run dev`. A new **Appear** tab appears next to FX.

## New files

| File | What it is |
|---|---|
| `appearance.ts` | The rendering engine (self-contained, embedded into code exports so preview and export match) |
| `appearanceTypes.ts` | Settings model, defaults, validation (old projects load with it off) |
| `appearancePresets.ts` | 8 appearance presets (appearance only) + 8 image looks (whole scenes) |
| `appearancePanel.tsx`, `appearance.css` | The Appear tab |
| `appearanceExport.ts` | Adds the engine to "Export code" output |
| `tools/apply-appearance-upgrade.mjs` | Applies the edits to the existing files |

## What you get

- **Styles**: Fine Dust, Luminous, Atmospheric, Spark, Starfield, Energy, Soft. **Particle mix** of sharp cores, soft glow, atmospheric and spark particles, with 8 size/brightness distributions and a variation seed (stable, no flicker).
- **Sharp cores first**: sub-pixel particles are batched and stay visible on any screen density; larger ones use cached sprites.
- **Selective glow**: only a chosen share of particles glow (rank-based, fades smoothly), 4 falloff curves, soft outer halo, radius/softness/threshold/colour controls.
- **Depth**: near/far size, brightness and opacity, perspective, small render-only pointer parallax and drift.
- **Formation light**: rim light, hollow centre and a sweeping sheen, which gives the bright-rim sphere look.
- **Colour response**: original, tint, white or ice, hue variation, depth tint, speed response.
- **Accents**: glints, spark flicker, brightness pulse, pointer glints. **Motion streaks** for fast particles (separate from the screen-persistence Trails).
- **Quality**: High / Balanced / Performance plus adaptive performance that eases glow back if the frame rate drops.
- **Image looks** (Presets tab and Appear tab): Dust Figure, Gold Veil, Emerald Orb, Neon Orb, Frost Crystal, Ember Field, Frost Orb, Ember Plasma. They replace the scene, like the other scene presets.
- **Two new formations** for the sphere looks (Generator tab, Spatial): **Dust Shell** and **Ring Shell**. Both are true circles on any canvas shape.

## Notes

- Appearance presets in the Appear tab change appearance only. The image looks change the whole scene.
- Export code uses the same engine, so the exported file looks like the preview.
- Heavy looks use 5,000-9,000 particles. On weak devices use Quality: Performance or lower the count.
- If your files differ from the GitHub versions and an edit point is not found, the script stops without changing anything and names the edit that failed.
