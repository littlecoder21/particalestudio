import type { Families, ShapeSpec } from "./types";

type Family = Families[string];
export const box: Family;
export const lathe: Family;
export const poly: Family;
export const extrude: Family;
export const tube: Family;
export const blob: Family;
export const group: Family;
export function miters(loop: number[][]): { edge: number[][]; miter: number[][] };
export function buildShape(build: Families, spec: ShapeSpec): Float32Array;
