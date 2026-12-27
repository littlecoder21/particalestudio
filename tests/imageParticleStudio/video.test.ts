import assert from "node:assert/strict";
import { test } from "node:test";
import { muxMp4, muxWebm } from "../../src/imageParticleStudio/export/muxers";
import { avcCodec, exportAttempts, fitVideoSize, MOBILE_PARTICLE_BUDGET, particleFraction, videoBitrate } from "../../src/imageParticleStudio/export/videoPlan";

test("video sizes are even, keep their shape and respect the longest side", () => {
  assert.deepEqual(fitVideoSize(1920, 1585), { width: 1920, height: 1586 });
  assert.deepEqual(fitVideoSize(1920, 2954, 1920), { width: 1248, height: 1920 });
  assert.deepEqual(fitVideoSize(1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(fitVideoSize(8192, 4096), { width: 3840, height: 1920 });
});

test("bitrate grows with size, frame rate and quality", () => {
  assert.ok(videoBitrate(1920, 1080, 60, "high") > videoBitrate(1920, 1080, 30, "high"));
  assert.ok(videoBitrate(1920, 1080, 30, "max") > videoBitrate(1920, 1080, 30, "high"));
  assert.ok(videoBitrate(1920, 1080, 30, "high") > videoBitrate(1280, 720, 30, "high"));
});

test("H.264 level follows the size and frame rate", () => {
  assert.equal(avcCodec("high", 1920, 1080, 30, 9_000_000), "avc1.640028");
  assert.equal(avcCodec("high", 1080, 1920, 60, 17_000_000), "avc1.64002a");
  assert.equal(avcCodec("baseline", 1280, 720, 30, 5_000_000), "avc1.42e01f");
});

test("phones draw at most the particle budget unless all particles are asked for", () => {
  assert.equal(particleFraction(1_000_000, "auto", true), MOBILE_PARTICLE_BUDGET / 1_000_000);
  assert.equal(particleFraction(1_000_000, "auto", false), 1);
  assert.equal(particleFraction(1_000_000, "full", true), 1);
  assert.ok(particleFraction(1_000_000, "light", false) < 0.2);
});

test("retries keep the requested size first and only then shrink", () => {
  const list = exportAttempts(1080, 1920, "auto");
  assert.deepEqual([list[0].width, list[0].height, list[0].software], [1080, 1920, false]);
  assert.equal(list[2].width * list[2].height, 1080 * 1920);
  const last = list[list.length - 1];
  assert.ok(Math.max(last.width, last.height) <= 854 && last.detail === "light");
});

const frames = (n: number) => Array.from({ length: n }, (_, i) => ({ data: new Uint8Array([i, 1, 2, 3]), key: i % 4 === 0, timestamp: Math.round((i * 1e6) / 30) }));
const text = async (b: Blob) => Buffer.from(await b.arrayBuffer()).toString("latin1");

test("MP4 puts the index before the data and points at it correctly", async () => {
  const blob = muxMp4({ width: 64, height: 64, fps: 30, frames: frames(10), avcC: new Uint8Array([1, 100, 0, 31, 255, 225, 0, 0, 0]) });
  const bytes = Buffer.from(await blob.arrayBuffer());
  const s = bytes.toString("latin1");
  assert.equal(blob.type, "video/mp4");
  assert.ok(s.indexOf("moov") < s.indexOf("mdat"));
  const offset = bytes.readUInt32BE(s.indexOf("stco") + 12);
  assert.equal(offset, s.indexOf("mdat") + 4);
  assert.deepEqual([...bytes.subarray(offset, offset + 4)], [0, 1, 2, 3]);
  assert.ok(!s.includes("ctts"), "frames in order need no composition offsets");
});

test("WebM is written with an index and one cluster per key frame", async () => {
  const s = await text(muxWebm({ width: 64, height: 64, fps: 30, frames: frames(10), codec: "V_VP9" }));
  assert.ok(s.includes("webm") && s.includes("V_VP9"));
  assert.equal(s.split("\x1f\x43\xb6\x75").length - 1, 3);
});

test("an empty recording is an error, not an empty file", () => {
  assert.throws(() => muxMp4({ width: 64, height: 64, fps: 30, frames: [], avcC: new Uint8Array() }));
});
