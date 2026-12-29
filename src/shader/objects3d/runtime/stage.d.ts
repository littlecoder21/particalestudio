import type { Stage, StageKit } from "./types";

export const FULL_VS: string;
export const BACK_FS: string;
export const VIEW: number;
export function createStage(canvas: HTMLCanvasElement, kit: StageKit): Stage | null;
