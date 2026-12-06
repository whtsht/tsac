import { base } from "./b.ts";

export const factor = 3;

export function scaled(n: number): number {
  return n * factor + base;
}
