/**
 * Pure decisions behind video export (no DOM, unit-tested in Node): output size, bitrate, codec strings, how much GPU work
 * to ask of the device, and what to try next when a phone refuses.
 */

export type VideoQuality = "standard" | "high" | "max";
export type VideoDetail = "auto" | "full" | "light";

/** Bits per pixel per frame. Particle dust is close to noise, which video codecs find expensive, so these are generous. */
const BITS_PER_PIXEL: Record<VideoQuality, number> = { standard: 0.09, high: 0.16, max: 0.26 };

/** Particles per frame a phone gets in "auto" (thinning keeps the picture: particle size follows the active count). */
export const MOBILE_PARTICLE_BUDGET = 450_000;
export const LIGHT_PARTICLE_BUDGET = 180_000;

const even = (n: number): number => Math.max(16, Math.round(n / 2) * 2);

/** Even dimensions (required by H.264) with the longest side at most `maxLong`, keeping the aspect ratio. */
export function fitVideoSize(width: number, height: number, maxLong = 3840): { width: number; height: number } {
  const w = Math.max(16, width || 16), h = Math.max(16, height || 16);
  const k = Math.min(1, maxLong / Math.max(w, h));
  return { width: even(w * k), height: even(h * k) };
}

export function videoBitrate(width: number, height: number, fps: number, quality: VideoQuality): number {
  // Doubling the frame rate does not need double the bits: neighbouring frames are more alike.
  const rate = 30 * Math.pow(Math.max(1, fps) / 30, 0.75);
  return Math.round(Math.max(2_000_000, Math.min(100_000_000, width * height * rate * BITS_PER_PIXEL[quality])));
}

/** [level byte, max macroblocks/s, max macroblocks/frame, max High-profile bits/s] */
const H264_LEVELS: [string, number, number, number][] = [
  ["1f", 108_000, 3600, 17_500_000], ["20", 216_000, 5120, 25_000_000], ["28", 245_760, 8192, 25_000_000],
  ["29", 245_760, 8192, 62_500_000], ["2a", 522_240, 8704, 62_500_000], ["32", 589_824, 22_080, 168_750_000],
  ["33", 983_040, 36_864, 300_000_000], ["34", 2_073_600, 36_864, 300_000_000],
];

export type H264Profile = "high" | "main" | "baseline";

/** The `avc1.PPCCLL` string for the lowest level that can carry this stream. */
export function avcCodec(profile: H264Profile, width: number, height: number, fps: number, bitrate: number): string {
  const frame = Math.ceil(width / 16) * Math.ceil(height / 16);
  const scale = profile === "high" ? 1 : 0.8;
  const level = H264_LEVELS.find(([, mbps, fs, br]) => frame <= fs && frame * fps <= mbps && bitrate <= br * scale) ?? H264_LEVELS[H264_LEVELS.length - 1];
  return `avc1.${{ high: "6400", main: "4d00", baseline: "42e0" }[profile]}${level[0]}`;
}

export function vp9Codec(width: number, height: number, fps: number): string {
  const rate = width * height * fps;
  const level = rate <= 83_558_400 ? "40" : rate <= 160_432_128 ? "41" : rate <= 311_951_360 ? "50" : rate <= 588_251_136 ? "51" : "52";
  return `vp09.00.${level}.08`;
}

/** Fraction of the particles to draw. */
export function particleFraction(total: number, detail: VideoDetail, mobile: boolean): number {
  if (total <= 0 || detail === "full") return 1;
  if (detail === "light") return Math.min(1, LIGHT_PARTICLE_BUDGET / total);
  return mobile ? Math.min(1, MOBILE_PARTICLE_BUDGET / total) : 1;
}

export interface Attempt {
  width: number;
  height: number;
  detail: VideoDetail;
  /** Ask the browser for its software encoder. */
  software: boolean;
  /** Route frames through a 2D canvas (for encoders that cannot read a WebGL canvas directly). */
  copy: boolean;
}

/**
 * What to try, in order. The frame rate never changes; the size only drops after the safer ways of encoding at the requested
 * size have failed.
 */
export function exportAttempts(width: number, height: number, detail: VideoDetail): Attempt[] {
  const size = fitVideoSize(width, height);
  const lighter: VideoDetail = "light";
  const list: Attempt[] = [
    { ...size, detail, software: false, copy: false },
    { ...size, detail: detail === "full" ? "auto" : detail, software: false, copy: true },
    { ...size, detail: lighter, software: true, copy: true },
  ];
  for (const long of [1920, 1280, 854]) {
    if (long < Math.max(size.width, size.height)) list.push({ ...fitVideoSize(size.width, size.height, long), detail: lighter, software: false, copy: true });
  }
  return list;
}
