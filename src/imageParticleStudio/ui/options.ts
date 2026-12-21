import type { LoopMode } from "../core/types";

export const LOOP_OPTIONS: { value: LoopMode; label: string }[] = [
  { value: "none", label: "Play once" },
  { value: "loop", label: "Loop" },
  { value: "pingpong", label: "Ping-pong" },
];
