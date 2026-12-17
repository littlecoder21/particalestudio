import asyncio, json, sys
from playwright.async_api import async_playwright

async def pixels(page):
    return await page.evaluate("""() => { const c = document.querySelector('.pc-canvas'); const x = c.getContext('2d'); const d = x.getImageData(0,0,c.width,c.height).data; let lit = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { const l = d[i]+d[i+1]+d[i+2]; if (l > 60) lit++; sum += l; } return { w: c.width, h: c.height, lit, sum }; }""")

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--no-sandbox"])
        ctx = await b.new_context(viewport={"width": 1000, "height": 600}, device_scale_factor=1)
        page = await ctx.new_page()
        errors = []; page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None); page.on("pageerror", lambda e: errors.append(str(e)))
        reqs = []; page.on("request", lambda r: reqs.append(r.url))
        await page.goto("file:///tmp/export/index.html"); await page.wait_for_timeout(800)
        out = {}
        out["mounted"] = await page.evaluate("() => !!document.querySelector('.pc-canvas') && !!window.ParticleCanvas")
        a = await pixels(page); out["lit_pixels"] = a["lit"]; out["canvas"] = [a["w"], a["h"]]
        await page.screenshot(path="/tmp/export/shot_idle.png")
        # drag to orbit → image must change
        before = a["sum"]
        await page.mouse.move(500, 300); await page.mouse.down(); await page.mouse.move(700, 340, steps=8); await page.mouse.up(); await page.wait_for_timeout(300)
        out["drag_changes_image"] = (await pixels(page))["sum"] != before
        await page.screenshot(path="/tmp/export/shot_drag.png")
        # pointer force (hover) → particles displaced
        await page.mouse.move(500, 300); await page.wait_for_timeout(500); await page.screenshot(path="/tmp/export/shot_hover.png")
        # api: info, pause, play, destroy
        info = await page.evaluate("() => document.querySelector('[data-particle-canvas]').__particleCanvas.info"); out["info"] = info
        out["destroy_removes_canvas"] = await page.evaluate("""() => { const el = document.querySelector('[data-particle-canvas]'); el.__particleCanvas.destroy(); return !document.querySelector('.pc-canvas'); }""")
        out["no_network_requests_beyond_local_files"] = [u for u in reqs if not u.startswith("file://")]
        out["console_errors"] = errors
        # single-file variant
        page2 = await ctx.new_page(); e2 = []; page2.on("pageerror", lambda e: e2.append(str(e))); await page2.goto("file:///tmp/export/single.html"); await page2.wait_for_timeout(600)
        out["single_file_renders"] = (await pixels(page2))["lit"] > 500; out["single_errors"] = e2
        # reduced motion: no animation loop, still draws a frame
        ctx3 = await b.new_context(viewport={"width": 800, "height": 500}, reduced_motion="reduce"); page3 = await ctx3.new_page(); await page3.goto("file:///tmp/export/index.html"); await page3.wait_for_timeout(500)
        inf3 = await page3.evaluate("() => document.querySelector('[data-particle-canvas]').__particleCanvas.info"); out["reduced_motion"] = {"animated": inf3["animated"], "running": inf3["running"], "lit": (await pixels(page3))["lit"] > 500}
        # offscreen pause: scroll the scene out of view
        page4 = await ctx.new_page(); await page4.set_content("<div style='height:3000px'></div><div id=s data-particle-canvas style='height:300px'></div>"); 
        await page4.add_script_tag(path="/tmp/export/particle-scene.js"); await page4.add_script_tag(path="/tmp/export/particle-canvas.js"); await page4.wait_for_timeout(300)
        out["offscreen_not_running"] = not (await page4.evaluate("() => document.getElementById('s').__particleCanvas.info.running"))
        await page4.evaluate("window.scrollTo(0, 3000)"); await page4.wait_for_timeout(400)
        out["running_when_visible"] = await page4.evaluate("() => document.getElementById('s').__particleCanvas.info.running")
        await b.close()
        print(json.dumps(out, indent=1))
asyncio.run(main())
