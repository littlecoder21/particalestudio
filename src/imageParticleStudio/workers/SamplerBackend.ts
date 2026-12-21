/** Where sampling runs. The editor uses a Web Worker; exports and tests use the main thread. */
import { runChain } from "./samplerCore";
import type { ChainJob, ChainResult } from "./samplerCore";

export interface SamplerBackend {
  /** Resolves with null when the job was superseded (cancelled) before it ran. */
  run(key: string, job: ChainJob): Promise<ChainResult | null>;
  /** Drops any queued (not yet running) job with this key. */
  cancel(key: string): void;
  dispose(): void;
}

/** Runs sampling on the calling thread, yielding between stages so the page stays responsive. */
export class MainThreadSampler implements SamplerBackend {
  private queue: { key: string; job: ChainJob; resolve: (r: ChainResult | null) => void; reject: (e: unknown) => void }[] = [];
  private busy = false;

  constructor(private readonly yieldBetweenStages = true) {}

  run(key: string, job: ChainJob): Promise<ChainResult | null> {
    this.cancel(key);
    return new Promise((resolve, reject) => { this.queue.push({ key, job, resolve, reject }); void this.pump(); });
  }

  cancel(key: string): void {
    this.queue = this.queue.filter((q) => { if (q.key === key) { q.resolve(null); return false; } return true; });
  }

  private async pump(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length) {
      const next = this.queue.shift()!;
      try { next.resolve(await runChain(next.job, this.yieldBetweenStages)); } catch (e) { next.reject(e); }
    }
    this.busy = false;
  }

  dispose(): void { for (const q of this.queue) q.resolve(null); this.queue = []; }
}


