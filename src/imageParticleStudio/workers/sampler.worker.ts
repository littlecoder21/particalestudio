/// <reference lib="webworker" />
import { runChain } from "./samplerCore";
import type { ChainJob } from "./samplerCore";
import { transferablesOf } from "../core/ParticleBuffer";

interface Request { id: number; job: ChainJob }

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = async (event: MessageEvent<Request>) => {
  const { id, job } = event.data;
  try {
    const result = await runChain(job, false);
    const transfer = result.buffers.flatMap(transferablesOf);
    scope.postMessage({ id, ok: true, result }, transfer);
  } catch (error) {
    scope.postMessage({ id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
