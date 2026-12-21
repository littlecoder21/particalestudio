# Image Particle Studio

A third studio next to the 2D and 3D ones (mode switch → **Image**). It turns photos into dense particle reconstructions (100 k – 500 k+ particles), breaks them up along their edges, and lets you shape, animate, export and re-play the result. Raw WebGL2, no new dependencies. Nothing in the existing studios, presets, exports or project formats was changed.

## Where things live

| Folder | What it does |
| --- | --- |
| `core/` | Project model (`types.ts`, `defaults.ts`, `project.ts` normalise/parse), parameter registry (`params.ts`, drives sliders **and** animation tracks), RNG, particle buffers |
| `image/` | Decode/rasterise (images, text, shapes), analysis (luminance, edges, saliency, background removal), sampling strategies, depth estimation, particle ↔ target mapping for morphs |
| `animation/` | Formation engine (CPU mirror of the GPU maths), easing, keyframe timeline, animation layers + triggers, playback |
| `rendering/` | WebGL2 renderer: transform-feedback simulation, 30 deformers, force fields, pointer interaction, shapes/glow, lighting, fog, post-FX, adaptive quality |
| `runtime/` | `StudioRuntime`: one object that owns sampling, rendering, playback, camera and pointer input (used by the editor, the exports and the tests) |
| `presets/` | 41 built-in presets + user presets |
| `state/` | Immutable project store with undo/redo, IndexedDB persistence, pure project edit operations |
| `export/` | Standalone HTML / JS / ES module / website package, PNG, PNG sequence, WebM, project and animation JSON; the embeddable player |
| `ui/` | The studio UI (toolbar, layers, 11 inspector tabs, timeline, preset browser, export dialog, gizmos, HUD, mobile layout) |

## How exports stay small and faithful

An export contains the project JSON (settings + the source images at analysis resolution), never particle arrays. The player re-samples with the same deterministic code as the editor, so a 260 000-particle piece is a few hundred KB. Verified in a real browser: the standalone HTML renders **pixel-identical** to the editor for the same project and fixed time steps.

## Commands

```bash
npm run test:image          # Node tests (sampling, mapping, formation, animation, presets, runtime, state, export payload)
npm run test:image:browser  # WebGL2 suite in headless Chromium (GPU vs CPU parity, 30 deformers, forces, presets, LOD ...)
npm run test:image:export   # exported HTML / JS / module / fallback / PNG / sequence / WebM in Chromium
npm run test:image:ui       # mounts the real React UI in Chromium and drives it
```

The browser scripts need `playwright` and a Chromium (`PLAYWRIGHT_MODULE`, `CHROME_PATH`, `ESBUILD_MODULE` can point at existing installs; see the header of each script).

## Known limits

- Particle blending in 3D is unsorted (additive/alpha blends are order-independent enough for dust, not for opaque overlapping layers).
- Sampling is deterministic per browser (image decoders differ slightly between browsers); the same project can sample a few particles differently elsewhere.
- Physics is a live simulation, so scrubbing the timeline backwards does not rewind it: springs re-converge and **Reset** snaps every particle home.
- "Depth" is brightness/colour/edge/noise/volume based, or a depth map you supply. A neural depth model can be plugged in with `registerDepthProvider`; without one the heuristic is used and the UI never claims "true 3D".
- Video export records in real time through `MediaRecorder` and cannot be transparent (use the PNG sequence for alpha).
- Performance was only measured on a software GL rasteriser here; check frame rates on your own GPU. Adaptive quality lowers the live particle count when frames run long.
