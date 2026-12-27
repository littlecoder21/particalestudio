/**
 * Tiny video containers for WebCodecs output, no dependencies: MP4 (H.264) and WebM (VP9 / VP8).
 *
 * Every encoded frame carries its own timestamp, so the file plays at exactly the chosen frame rate however long the device
 * needed to render it. Frame data is never copied into one big buffer: the Blob is assembled from the parts, which matters on
 * phones with little memory. Both files put their index first, so they start playing (and upload) without reading to the end.
 */

export interface EncodedFrame {
  data: Uint8Array;
  key: boolean;
  /** Presentation time in microseconds. */
  timestamp: number;
}

export interface MuxInput {
  width: number;
  height: number;
  fps: number;
  /** In decode order (the order the encoder produced them). */
  frames: EncodedFrame[];
}

export interface ColorInfo { primaries?: string | null; transfer?: string | null; matrix?: string | null; fullRange?: boolean | null }

/* ───────────────────────────── byte helpers ───────────────────────────── */

const bytes = (...v: number[]): Uint8Array => Uint8Array.from(v);
const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const u16 = (n: number): Uint8Array => bytes((n >>> 8) & 255, n & 255);
const u32 = (n: number): Uint8Array => bytes((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const zeros = (n: number): Uint8Array => new Uint8Array(n);

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const toBlob = (parts: Uint8Array[], type: string): Blob => new Blob(parts as unknown as BlobPart[], { type });

/* ───────────────────────────── MP4 ───────────────────────────── */

const box = (type: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
};
const fullBox = (type: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array =>
  box(type, bytes(version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255), ...parts);

const MATRIX = concat([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);

const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFER: Record<string, number> = { bt709: 1, smpte170m: 6, "iec61966-2-1": 13 };
const COEFFS: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

/** `colr` tells players how to turn YUV back into RGB; without it some phones show washed-out colours. */
function colrBox(c: ColorInfo | undefined): Uint8Array {
  const p = c?.primaries ? PRIMARIES[c.primaries] : undefined;
  const t = c?.transfer ? TRANSFER[c.transfer] : undefined;
  const m = c?.matrix ? COEFFS[c.matrix] : undefined;
  if (p === undefined || t === undefined || m === undefined) return new Uint8Array(0);
  return box("colr", ascii("nclx"), u16(p), u16(t), u16(m), bytes(c?.fullRange ? 0x80 : 0));
}

/** Run-length table used by `stts` and `ctts`. */
function runs(values: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && last[1] === v) last[0]++; else out.push([1, v]);
  }
  return out;
}

export function muxMp4(input: MuxInput & { avcC: Uint8Array; color?: ColorInfo }): Blob {
  const { width, height, fps, frames, avcC } = input;
  if (!frames.length) throw new Error("There are no frames to write");
  const timescale = Math.round(fps * 1000);
  const delta = 1000;
  const n = frames.length;
  const duration = n * delta;
  const first = Math.min(...frames.map((f) => f.timestamp));
  // Composition offsets are only non-zero if the encoder reordered frames (B-frames).
  const offsets = frames.map((f, i) => Math.round(((f.timestamp - first) / 1e6) * fps) * delta - i * delta);
  const reordered = offsets.some((o) => o !== 0);
  const payload = frames.reduce((s, f) => s + f.data.length, 0);
  if (payload > 0xfff00000) throw new Error("The video is larger than 4 GB. Use a shorter clip or a lower quality.");

  const ftyp = box("ftyp", ascii("isom"), u32(512), ascii("isomiso2avc1mp41"));
  const mvhd = fullBox("mvhd", 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2));
  const tkhd = fullBox("tkhd", 0, 3, u32(0), u32(0), u32(1), u32(0), u32(duration), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width * 65536), u32(height * 65536));
  const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(0x55c4), u16(0));
  const hdlr = fullBox("hdlr", 0, 0, u32(0), ascii("vide"), zeros(12), ascii("VideoHandler"), bytes(0));
  const avc1 = box("avc1", zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(24), u16(0xffff), box("avcC", avcC), colrBox(input.color));
  const stsd = fullBox("stsd", 0, 0, u32(1), avc1);
  const stts = fullBox("stts", 0, 0, u32(1), u32(n), u32(delta));
  const keys = frames.flatMap((f, i) => (f.key ? [u32(i + 1)] : []));
  const stss = fullBox("stss", 0, 0, u32(keys.length), ...keys);
  const cttsRuns = reordered ? runs(offsets) : [];
  const ctts = reordered ? fullBox("ctts", 1, 0, u32(cttsRuns.length), ...cttsRuns.flatMap(([count, v]) => [u32(count), u32(v >>> 0)])) : new Uint8Array(0);
  const stsc = fullBox("stsc", 0, 0, u32(1), u32(1), u32(n), u32(1));
  const stsz = fullBox("stsz", 0, 0, u32(0), u32(n), ...frames.map((f) => u32(f.data.length)));

  const moov = (mdatStart: number): Uint8Array => {
    const stco = fullBox("stco", 0, 0, u32(1), u32(mdatStart));
    const stbl = box("stbl", stsd, stts, ctts, stss, stsc, stsz, stco);
    const dinf = box("dinf", fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1)));
    const minf = box("minf", fullBox("vmhd", 0, 1, zeros(8)), dinf, stbl);
    return box("moov", mvhd, box("trak", tkhd, box("mdia", mdhd, hdlr, minf)));
  };
  // The offset is a fixed-width number, so measuring with 0 gives the final size of the index.
  const start = ftyp.length + moov(0).length + 8;
  return toBlob([ftyp, moov(start), concat([u32(payload + 8), ascii("mdat")]), ...frames.map((f) => f.data)], "video/mp4");
}

/* ───────────────────────────── WebM ───────────────────────────── */

/** EBML variable-length size. */
function vint(n: number): Uint8Array {
  let len = 1;
  while (len < 8 && n >= Math.pow(2, 7 * len) - 1) len++;
  const out = new Uint8Array(len);
  let v = n;
  for (let i = len - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

function uint(n: number, width = 0): Uint8Array {
  const out: number[] = [];
  let v = n;
  do { out.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0);
  while (out.length < width) out.unshift(0);
  return Uint8Array.from(out);
}

const id = (hex: number): Uint8Array => uint(hex);
const el = (hex: number, ...parts: Uint8Array[]): Uint8Array => {
  const body = concat(parts);
  return concat([id(hex), vint(body.length), body]);
};
const float64 = (n: number): Uint8Array => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setFloat64(0, n);
  return out;
};

export function muxWebm(input: MuxInput & { codec: "V_VP9" | "V_VP8" }): Blob {
  const { width, height, fps, frames, codec } = input;
  if (!frames.length) throw new Error("There are no frames to write");
  const ms = frames.map((f) => Math.round(f.timestamp / 1000));
  const header = el(0x1a45dfa3, el(0x4286, uint(1)), el(0x42f7, uint(1)), el(0x42f2, uint(4)), el(0x42f3, uint(8)), el(0x4282, ascii("webm")), el(0x4287, uint(2)), el(0x4285, uint(2)));
  const info = el(0x1549a966, el(0x2ad7b1, uint(1_000_000)), el(0x4489, float64((frames.length * 1000) / fps)), el(0x4d80, ascii("particle-studio")), el(0x5741, ascii("particle-studio")));
  const tracks = el(0x1654ae6b, el(0xae, el(0xd7, uint(1)), el(0x73c5, uint(1)), el(0x83, uint(1)), el(0x9c, uint(0)), el(0x86, ascii(codec)), el(0xe0, el(0xb0, uint(width)), el(0xba, uint(height)))));

  // One cluster per key frame (and never longer than the 16-bit block offset allows).
  const clusters: { time: number; parts: Uint8Array[]; size: number }[] = [];
  let group: number[] = [];
  const flush = () => {
    if (!group.length) return;
    const time = ms[group[0]];
    const body: Uint8Array[] = [el(0xe7, uint(time))];
    for (const i of group) {
      const f = frames[i];
      const rel = ms[i] - time;
      body.push(concat([id(0xa3), vint(f.data.length + 4), bytes(0x81), u16(rel & 0xffff), bytes(f.key ? 0x80 : 0)]), f.data);
    }
    const size = body.reduce((s, p) => s + p.length, 0);
    const head = concat([id(0x1f43b675), vint(size)]);
    clusters.push({ time, parts: [head, ...body], size: head.length + size });
    group = [];
  };
  frames.forEach((f, i) => {
    if (group.length && (f.key || ms[i] - ms[group[0]] > 30_000)) flush();
    group.push(i);
  });
  flush();

  // Cue positions are fixed-width, so the index can be measured before the offsets are known.
  const cues = (first: number): Uint8Array => {
    let pos = first;
    return el(0x1c53bb6b, ...clusters.map((c) => {
      const point = el(0xbb, el(0xb3, uint(c.time, 8)), el(0xb7, el(0xf7, uint(1)), el(0xf1, uint(pos, 8))));
      pos += c.size;
      return point;
    }));
  };
  const index = cues(info.length + tracks.length + cues(0).length);
  const size = info.length + tracks.length + index.length + clusters.reduce((s, c) => s + c.size, 0);
  return toBlob([header, concat([id(0x18538067), vint(size)]), info, tracks, index, ...clusters.flatMap((c) => c.parts)], "video/webm");
}
