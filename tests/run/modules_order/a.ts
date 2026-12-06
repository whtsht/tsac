import { b, fromB } from "./b.ts";

console.log("a start", b);

export const a = b + 1;

export function fromA(): string {
  return "fromA";
}

console.log("a end", fromB());
