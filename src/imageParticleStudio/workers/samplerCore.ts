/**
 * The sampling job shared by the Web Worker and the main-thread fallback: sample every image of a layer's asset chain and
 * align consecutive images so particle i keeps its identity across the whole morph chain.
 */
import { alignTo, mapParticles } from "../image/ImageMapper";
import { sampleImage } from "../image/ImageSampler";
import type { RGBAImage } from "../image/ImageAnalyzer";
import type { ParticleBuffer } from "../core/ParticleBuffer";
import type { DepthConfig, MorphMapping, SamplingConfig } from "../core/types";

export interface ChainImage { image: RGBAImage; depthImage?: RGBAImage | null }
export interface ChainJob {
  images: ChainImage[];
  sampling: SamplingConfig;
  depth: DepthConfig;
  mapping: MorphMapping;
}

export interface ChainResult { buffers: ParticleBuffer[]; ms: number }

export async function runChain(job: ChainJob, yieldBetweenStages: boolean): Promise<ChainResult> {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const sampled: ParticleBuffer[] = [];
  for (let i = 0; i < job.images.length; i++) {
    const { image, depthImage } = job.images[i];
    const result = await sampleImage({ image, importedDepth: depthImage ?? null, sampling: job.sampling, depth: job.depth }, { yieldBetweenStages });
    sampled.push(result.buffer);
  }
  const buffers: ParticleBuffer[] = [sampled[0]];
  for (let i = 1; i < sampled.length; i++) {
    const map = mapParticles(buffers[i - 1], sampled[i], job.mapping, job.sampling.seed + i * 101);
    buffers.push(alignTo(buffers[i - 1], sampled[i], map, job.sampling.seed + i * 101));
    if (yieldBetweenStages) await new Promise<void>((r) => setTimeout(r, 0));
  }
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { buffers, ms: t1 - t0 };
}
