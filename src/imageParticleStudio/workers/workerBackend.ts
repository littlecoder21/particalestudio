/** Sampling in a dedicated Web Worker (editor only: the standalone export bundle has no worker). */
import type { SamplerBackend } from "./SamplerBackend";
import { MainThreadSampler } from "./SamplerBackend";
import type { ChainJob, ChainResult } from "./samplerCore";

interface Pending { key: string; job: ChainJob; resolve: (r: ChainResult | null) => void; reject: (e: unknown) => void }

export class WorkerSampler implements SamplerBackend {
  private worker: Worker | null = null;
  private fallback: MainThreadSampler | null = null;
  private queue: Pending[] = [];
  private current: (Pending & { id: number }) | null = null;
  private nextId = 1;

  private ensure(): Worker | null {
    if (this.worker) return this.worker;
    if (typeof Worker === "undefined") return null;
    try {
      const w = new Worker(new URL("./sampler.worker.ts", import.meta.url), { type: "module" });
      w.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: ChainResult; error?: string }>) => {
        const cur = this.current;
        if (!cur || cur.id !== e.data.id) return;
        this.current = null;
        if (e.data.ok && e.data.result) cur.resolve(e.data.result); else cur.reject(new Error(e.data.error ?? "Sampling failed"));
        this.pump();
      };
      w.onerror = () => {
        // The worker could not start (blocked or unsupported): finish everything on the main thread instead.
        this.worker = null;
        this.fallback = this.fallback ?? new MainThreadSampler();
        const jobs = [...(this.current ? [this.current] : []), ...this.queue];
        this.current = null; this.queue = [];
        for (const j of jobs) this.fallback.run(j.key, j.job).then(j.resolve, j.reject);
      };
      this.worker = w;
      return w;
    } catch {
      return null;
    }
  }

  run(key: string, job: ChainJob): Promise<ChainResult | null> {
    if (this.fallback) return this.fallback.run(key, job);
    const worker = this.ensure();
    if (!worker) { this.fallback = new MainThreadSampler(); return this.fallback.run(key, job); }
    this.cancel(key);
    return new Promise((resolve, reject) => { this.queue.push({ key, job, resolve, reject }); this.pump(); });
  }

  cancel(key: string): void {
    this.queue = this.queue.filter((q) => { if (q.key === key) { q.resolve(null); return false; } return true; });
    this.fallback?.cancel(key);
  }

  private pump(): void {
    if (this.current || !this.worker) return;
    const next = this.queue.shift();
    if (!next) return;
    const id = this.nextId++;
    this.current = { ...next, id };
    // Pixel arrays are copied (not transferred): decoded images are cached and reused by later jobs.
    this.worker.postMessage({ id, job: next.job });
  }

  dispose(): void {
    for (const q of this.queue) q.resolve(null);
    this.queue = [];
    this.current?.resolve(null);
    this.current = null;
    this.worker?.terminate();
    this.worker = null;
    this.fallback?.dispose();
  }
}
