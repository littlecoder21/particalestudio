/**
 * Real-browser checks of video export (export/video.ts). Needs Google Chrome (for H.264), ffmpeg and ffprobe.
 *   npx tsx tools/image-studio-browser/videoCheck.mts          quick cases
 *   IPS_LONG=1 npx tsx tools/image-studio-browser/videoCheck.mts   also 15 s of 1080 × 1920 at 60 fps on an emulated phone
 * Environment: ESBUILD_MODULE, PLAYWRIGHT_MODULE, CHROME_PATH (see run.mjs), IPS_OUT for the output folder.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.IPS_OUT ?? join(here, "../../.test-output/image-studio");
mkdirSync(outDir, { recursive: true });

const esbuild = await import(process.env.ESBUILD_MODULE ? pathToFileURL(process.env.ESBUILD_MODULE).href : "esbuild");
const pw = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const chromium = pw.chromium ?? pw.default?.chromium;

const bundle = await esbuild.build({ entryPoints: [join(here, "videoEntry.ts")], bundle: true, write: false, format: "iife", target: "es2022", platform: "browser", logLevel: "error" });
const code = bundle.outputFiles[0].text;
// WebCodecs only exists on secure origins, so the page is served rather than set as content.
const server = createServer((req, res) => {
  if (req.url === "/v.js") res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" }).end(code);
  else res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(`<!doctype html><body><script src="/v.js"></script>`);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;

const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : "chrome",
  executablePath: process.env.CHROME_PATH,
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox", "--enable-webgl"],
});
const PHONE = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 };

async function exportIn(options: Record<string, unknown>, context: Record<string, unknown> = {}) {
  const ctx = await browser.newContext(context);
  const page = await ctx.newPage();
  await page.goto(url);
  page.setDefaultTimeout(0);
  const result = await page.evaluate((o: unknown) => (window as any).V.run(o), options);
  await ctx.close();
  return result;
}

const results: boolean[] = [];
async function test(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push(true); console.log(`PASS  ${name}`); }
  catch (e: any) { results.push(false); console.log(`FAIL  ${name}\n      ${String(e?.message ?? e).split("\n").join("\n      ")}`); }
}
const expect = (c: unknown, m: string) => { if (!c) throw new Error(m); };
const save = (name: string, dataUrl: string) => { const p = join(outDir, name); writeFileSync(p, Buffer.from(dataUrl.split(",")[1], "base64")); return p; };

function probe(file: string) {
  const json = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=codec_name,width,height,nb_read_frames,profile:format=duration,bit_rate:frame=pts_time,key_frame", "-of", "json", file], { maxBuffer: 1 << 26 }).toString());
  const decode = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-f", "null", "-"]);
  const times: number[] = json.frames.map((f: any) => Number(f.pts_time));
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  return { ...json.streams[0], frames: Number(json.streams[0].nb_read_frames), duration: Number(json.format.duration), mbps: Number(json.format.bit_rate) / 1e6, gapMin: Math.min(...gaps), gapMax: Math.max(...gaps), errors: decode.stderr.toString().trim() };
}

/** Every frame present, evenly spaced, decodable. */
function checkFile(file: string, o: { width: number; height: number; fps: number; frames: number; codec: string }) {
  const p = probe(file);
  console.log(`      ${p.codec_name} ${p.profile ?? ""} ${p.width}×${p.height}, ${p.frames} frames, ${p.duration.toFixed(3)} s, ${p.mbps.toFixed(1)} Mbps, frame gap ${(p.gapMin * 1000).toFixed(1)}–${(p.gapMax * 1000).toFixed(1)} ms`);
  expect(p.codec_name === o.codec, `codec ${p.codec_name}`);
  expect(p.width === o.width && p.height === o.height, `size ${p.width}×${p.height}`);
  expect(p.frames === o.frames, `frames ${p.frames} of ${o.frames}`);
  expect(Math.abs(p.duration - o.frames / o.fps) < 0.05, `duration ${p.duration}`);
  // WebM stores whole milliseconds, so 60 fps alternates between 16 and 17 ms there.
  expect(p.gapMin > 1 / o.fps - 0.0015 && p.gapMax < 1 / o.fps + 0.0015, "uneven frame timing");
  expect(!p.errors, `decode errors: ${p.errors.slice(0, 300)}`);
}

const small = { width: 640, height: 360, fps: 30, duration: 1.5, count: 20_000 };

await test("MP4: every frame, exact timing, close to the lossless render", async () => {
  const r = await exportIn(small);
  expect(r.ok, r.error);
  expect(r.ext === "mp4" && !r.realtime && r.attempts === 1, JSON.stringify({ ...r, data: undefined }));
  const file = save("video.mp4", r.data);
  checkFile(file, { ...small, frames: 45, codec: "h264" });
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(url);
  const frames: string[] = await page.evaluate((o: unknown) => (window as any).V.lossless(o), small);
  await ctx.close();
  frames.forEach((f, i) => save(`ref_${String(i + 1).padStart(3, "0")}.png`, f));
  const psnr = spawnSync("ffmpeg", ["-i", file, "-framerate", "30", "-i", join(outDir, "ref_%03d.png"), "-lavfi", "[0:v]format=yuv420p[a];[1:v]scale=out_color_matrix=bt709,format=yuv420p[b];[a][b]psnr", "-f", "null", "-"]).stderr.toString();
  const value = Number(/PSNR y:([\d.]+)/.exec(psnr)?.[1]);
  console.log(`      luma PSNR against the lossless frames: ${value.toFixed(1)} dB`);
  expect(value > 30, `the video differs too much from the render (${value} dB)`);
});

await test("WebM when the device has no H.264 encoder", async () => {
  const r = await exportIn({ ...small, fault: "noH264" });
  expect(r.ok, r.error);
  expect(r.ext === "webm" && !r.realtime, `${r.ext} ${r.realtime}`);
  checkFile(save("video.webm", r.data), { ...small, frames: 45, codec: "vp9" });
});

await test("odd sizes are made even", async () => {
  const r = await exportIn({ ...small, width: 639, height: 361, duration: 0.5 });
  expect(r.ok, r.error);
  checkFile(save("video-odd.mp4", r.data), { width: 640, height: 362, fps: 30, frames: 15, codec: "h264" });
});

for (const fault of ["loseContext", "encoderError"] as const) {
  await test(`recovers after ${fault === "loseContext" ? "a lost graphics context" : "an encoder error"}`, async () => {
    const r = await exportIn({ ...small, fault });
    expect(r.ok, r.error);
    console.log(`      succeeded on attempt ${r.attempts}`);
    expect(r.attempts === 2, `attempts ${r.attempts}`);
    checkFile(save(`video-${fault}.mp4`, r.data), { ...small, frames: 45, codec: "h264" });
  });
}

await test("reports a clear error when nothing works", async () => {
  const r = await exportIn({ ...small, fault: "alwaysFail" });
  console.log(`      ${r.error}`);
  expect(!r.ok && /Video export failed/.test(r.error), "expected a readable failure");
});

await test("cancel stops the export", async () => {
  const r = await exportIn({ ...small, duration: 10, fault: "cancel" });
  expect(!r.ok && r.error.startsWith("AbortError"), r.error ?? "not cancelled");
});

await test("falls back to real-time recording without WebCodecs", async () => {
  const r = await exportIn({ ...small, duration: 1, fault: "noWebCodecs" });
  expect(r.ok, r.error);
  expect(r.realtime && r.notes.length === 1, JSON.stringify(r.notes));
  save(`video-recorded.${r.ext}`, r.data);
});

if (process.env.IPS_LONG) {
  await test("phone: 15 s of 1080 × 1920 at 60 fps", async () => {
    const o = { width: 1080, height: 1920, fps: 60, duration: 15, count: 60_000 };
    const r = await exportIn(o, PHONE);
    expect(r.ok, r.error);
    console.log(`      phone profile: ${r.mobile}, attempt ${r.attempts}, took ${r.seconds.toFixed(0)} s on software graphics, ${(r.data.length * 0.75 / 1e6).toFixed(1)} MB`);
    expect(r.mobile && r.attempts === 1 && !r.realtime, JSON.stringify({ ...r, data: undefined }));
    checkFile(save("video-phone.mp4", r.data), { width: 1080, height: 1920, fps: 60, frames: 900, codec: "h264" });
  });
}

await browser.close();
server.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
