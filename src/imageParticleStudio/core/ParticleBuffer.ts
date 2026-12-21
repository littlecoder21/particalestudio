/**
 * CPU-side particle storage (structure of arrays). Produced by the sampler, consumed by the GPU uploader and the
 * morph mapper. Nothing here changes per frame: animated state (position, velocity, formation progress) lives on the GPU.
 *
 * Particle identity: a particle's id is its index. The sampler is deterministic, so the same image, settings and seed
 * always produce the same id for the same point, and any prefix of the arrays is a thinner but still well spread image
 * (the order is either a progressive blue-noise sequence or a seeded shuffle), which is what adaptive quality relies on.
 */

/** Floats per particle in the interleaved static GPU attribute block (see packStatic). */
export const STATIC_STRIDE = 12;

export interface ParticleBuffer {
  count: number;
  capacity: number;
  /** Image-space position: x in [-aspect, aspect], y in [-1, 1] (image height is 2). */
  x: Float32Array;
  y: Float32Array;
  /** Original position in the source image, 0..1, v = 0 at the top. */
  u: Float32Array;
  v: Float32Array;
  /** Raw depth 0..1 (1 = near). The GPU turns it into z with the live depth controls. */
  depth: Float32Array;
  /** Depth-map gradient in world units (used to light the surface); not a unit normal. */
  nx: Float32Array;
  ny: Float32Array;
  /** RGBA8 colour. */
  color: Uint8Array;
  /** Base size, relative: dense regions get smaller particles. */
  size: Float32Array;
  /** Three stable random numbers per particle, 0..1. */
  rand: Float32Array;
  /** 1 at the subject boundary, 0 deep inside it; drives edge dispersion. */
  edge: Float32Array;
  /** Source luminance 0..1. */
  luma: Float32Array;
  /** Colour region / group id. */
  group: Uint8Array;
  aspect: number;
}

const pool: ParticleBuffer[] = [];
const POOL_LIMIT = 3;

function allocate(capacity: number): ParticleBuffer {
  return {
    count: 0, capacity, aspect: 1,
    x: new Float32Array(capacity), y: new Float32Array(capacity), u: new Float32Array(capacity), v: new Float32Array(capacity),
    depth: new Float32Array(capacity), nx: new Float32Array(capacity), ny: new Float32Array(capacity), color: new Uint8Array(capacity * 4),
    size: new Float32Array(capacity), rand: new Float32Array(capacity * 3), edge: new Float32Array(capacity), luma: new Float32Array(capacity),
    group: new Uint8Array(capacity),
  };
}

/** Takes a buffer with at least `capacity` slots from the pool (or allocates one). Memory is reused between re-samples. */
export function acquireBuffer(capacity: number): ParticleBuffer {
  const index = pool.findIndex((b) => b.capacity >= capacity && b.capacity <= capacity * 2);
  if (index >= 0) {
    const [buffer] = pool.splice(index, 1);
    buffer.count = 0;
    return buffer;
  }
  return allocate(capacity);
}

export function releaseBuffer(buffer: ParticleBuffer): void {
  buffer.count = 0;
  if (pool.length >= POOL_LIMIT) pool.shift();
  pool.push(buffer);
}

export const poolSize = (): number => pool.length;

/** Writes the interleaved static attributes into `out` (length >= count * STATIC_STRIDE) and RGBA8 into `colorOut`. */
export function packStatic(b: ParticleBuffer, out: Float32Array, colorOut: Uint8Array): void {
  const n = b.count;
  for (let i = 0, o = 0; i < n; i++, o += STATIC_STRIDE) {
    out[o] = b.x[i]; out[o + 1] = b.y[i]; out[o + 2] = b.depth[i]; out[o + 3] = b.size[i];
    out[o + 4] = b.rand[i * 3]; out[o + 5] = b.rand[i * 3 + 1]; out[o + 6] = b.rand[i * 3 + 2]; out[o + 7] = b.edge[i];
    out[o + 8] = b.nx[i]; out[o + 9] = b.ny[i]; out[o + 10] = b.group[i]; out[o + 11] = b.luma[i];
  }
  colorOut.set(b.color.subarray(0, n * 4));
}

/** A copy that owns its memory (for results that cross a worker boundary and for tests). */
export function cloneBuffer(b: ParticleBuffer): ParticleBuffer {
  const c = allocate(Math.max(1, b.count));
  c.count = b.count; c.aspect = b.aspect;
  const n = b.count;
  c.x.set(b.x.subarray(0, n)); c.y.set(b.y.subarray(0, n)); c.u.set(b.u.subarray(0, n)); c.v.set(b.v.subarray(0, n));
  c.depth.set(b.depth.subarray(0, n)); c.nx.set(b.nx.subarray(0, n)); c.ny.set(b.ny.subarray(0, n)); c.color.set(b.color.subarray(0, n * 4));
  c.size.set(b.size.subarray(0, n)); c.rand.set(b.rand.subarray(0, n * 3)); c.edge.set(b.edge.subarray(0, n)); c.luma.set(b.luma.subarray(0, n));
  c.group.set(b.group.subarray(0, n));
  return c;
}

/** Order-sensitive 32-bit digest of a buffer, used to prove that sampling is deterministic. */
export function digestBuffer(b: ParticleBuffer): string {
  let h = 2166136261 >>> 0;
  const mix = (value: number) => { h = Math.imul(h ^ (value | 0), 16777619) >>> 0; };
  for (let i = 0; i < b.count; i++) {
    mix(Math.round(b.x[i] * 4096)); mix(Math.round(b.y[i] * 4096)); mix(Math.round(b.depth[i] * 4096));
    mix(b.color[i * 4]); mix(b.color[i * 4 + 1]); mix(b.color[i * 4 + 2]); mix(b.group[i]);
  }
  return `${b.count}:${h.toString(16)}`;
}

/** Typed arrays that can be transferred (not copied) from a worker. */
export function transferablesOf(b: ParticleBuffer): ArrayBuffer[] {
  return [b.x.buffer, b.y.buffer, b.u.buffer, b.v.buffer, b.depth.buffer, b.nx.buffer, b.ny.buffer, b.color.buffer, b.size.buffer, b.rand.buffer, b.edge.buffer, b.luma.buffer, b.group.buffer] as ArrayBuffer[];
}
