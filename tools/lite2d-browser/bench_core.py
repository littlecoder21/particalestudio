import asyncio, json
from playwright.async_api import async_playwright
JS = r"""
async (cfg) => {
  const out = [];
  const mkFrame = (n, W, H, kind) => {
    const pos = new Float32Array(n*3), nrm = new Float32Array(n*3), t = new Float32Array(n), size = new Float32Array(n).fill(1), alpha = new Float32Array(n).fill(0.8), phase = new Float32Array(n), layer = new Uint8Array(n);
    for (let i = 0; i < n; i++) { const u=(i+.5)/n, a=Math.acos(1-2*u), b=Math.PI*(1+Math.sqrt(5))*i, x=Math.sin(a)*Math.cos(b), y=Math.cos(a), z=Math.sin(a)*Math.sin(b); pos.set([x*1.2,y*1.2,z*1.2],i*3); nrm.set([x,y,z],i*3); t[i]=(i*0.618)%1; phase[i]=(i*0.37)%1; }
    const lut = new Uint8Array(256*16); for (let i=0;i<lut.length;i+=4){ lut[i]=255; lut[i+1]=160+((i>>2)&63); lut[i+2]=120; lut[i+3]=255; }
    return { n, pos, nrm, t, size, alpha, phase, layer, vel:null, W, H, cx:W/2, cy:H/2, ex:0,ey:0,ez:4, rx:1,ry:0,rz:0, ux:0,uy:1,uz:0, fx:0,fy:0,fz:-1, ortho:false, near:0.05, ps:H/(2*Math.tan(Math.PI*45/360)), rollC:1, rollS:0, focus:4, range:1.2,
      baseSize: 0.0075*(cfg.sizeMul||1), sizeVar:0.35, sizeAtt:true, opacity:0.85, norm: Math.min(3, Math.max(0.35, Math.sqrt(80000/Math.max(1,n)))), colScale:1.4, edge:0.4, depthFade:0.5, depthColor:0, velColor:0, lighting:0.4, lx:0.3, ly:0.5, lz:0.8, softness:0.8, spriteKind: kind,
      layerSize:[1,1,1,1], layerOpacity:[1,1,1,1], lut, lutId:1, slices:1, time:0 };
  };
  for (const scale of cfg.scales) for (const kind of cfg.kinds) for (const n of cfg.counts) {
    const W = Math.round(960*scale), H = Math.round(540*scale), c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d', {alpha:true});
    const core = createCanvasCore(), f = mkFrame(n, W, H, kind), h0 = performance.memory ? performance.memory.usedJSHeapSize : 0, t0 = performance.now();
    const frame = (i) => { const yaw = i*0.02, d = 4; f.ex = Math.sin(yaw)*d; f.ez = Math.cos(yaw)*d; f.fx = -Math.sin(yaw); f.fz = -Math.cos(yaw); f.rx = Math.cos(yaw); f.rz = -Math.sin(yaw);
      ctx.globalCompositeOperation='source-over'; ctx.fillStyle='#05060a'; ctx.fillRect(0,0,W,H); ctx.globalCompositeOperation='lighter'; const st = core.draw(ctx, f); ctx.getImageData(0,0,1,1); return st; };
    frame(0); const init = performance.now() - t0; for (let i=1;i<=15;i++) frame(i);
    const times = []; let st; for (let i=0;i<cfg.frames;i++){ const a=performance.now(); st = frame(20+i); times.push(performance.now()-a); }
    times.sort((a,b)=>a-b); const mean = times.reduce((s,v)=>s+v,0)/times.length, sd = Math.sqrt(times.reduce((s,v)=>s+(v-mean)**2,0)/times.length);
    out.push({ scale, kind, n, initMs: +init.toFixed(1), meanMs: +mean.toFixed(2), p95Ms: +times[Math.floor(times.length*0.95)].toFixed(2), sdMs: +sd.toFixed(2), drawn: st.drawn, groups: st.groups, heapMB: performance.memory ? +((performance.memory.usedJSHeapSize-h0)/1048576).toFixed(1) : null });
    core.dispose(); await new Promise(r=>setTimeout(r,10));
  }
  return out;
}
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--no-sandbox", "--enable-precise-memory-info"])
        page = await b.new_page(viewport={"width": 1000, "height": 600})
        await page.set_content("<body></body>"); await page.add_script_tag(path="/tmp/export/particle-canvas.js")
        res = await page.evaluate(JS, {"counts": [100, 250, 500, 1000, 5000, 20000, 50000], "kinds": ["square", "soft"], "scales": [1, 2], "frames": 60, "sizeMul": 1})
        ua = await page.evaluate("navigator.userAgent"); cores = await page.evaluate("navigator.hardwareConcurrency")
        json.dump({"ua": ua, "cores": cores, "rows": res}, open("/tmp/export/bench_core.json", "w"), indent=1)
        print(ua, "cores", cores)
        print(f"{'dpr':>3} {'sprite':>6} {'n':>6} {'init':>7} {'mean':>7} {'p95':>7} {'sd':>6} {'drawn':>6} {'groups':>6} {'heapMB':>6}")
        for r in res: print(f"{r['scale']:>3} {r['kind']:>6} {r['n']:>6} {r['initMs']:>7} {r['meanMs']:>7} {r['p95Ms']:>7} {r['sdMs']:>6} {r['drawn']:>6} {r['groups']:>6} {str(r['heapMB']):>6}")
        await b.close()
asyncio.run(main())
