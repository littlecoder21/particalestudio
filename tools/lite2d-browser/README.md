# Real-browser checks for the Canvas 2D export (optional developer tools)

Needs Python Playwright (`pip install playwright && playwright install chromium`) — not a project dependency.

```
npx tsx tools/lite2d-browser/gen.ts 2000 /tmp/export     # build a demo export (sphere) into /tmp/export
python tools/lite2d-browser/browser_test.py              # load it in Chromium: render, drag, hover force, destroy(), reduced motion, pause off-screen
python tools/lite2d-browser/bench_core.py                # per-frame cost of the shared 2D core for 100 … 50,000 particles
```
Paths inside the .py files point at /tmp/export; edit them if needed.
