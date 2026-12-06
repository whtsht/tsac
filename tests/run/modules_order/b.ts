import { fromA } from "./a.ts";
import { c } from "./c.ts";

console.log("b start", c);

export const b = 10;

export function fromB(): string {
  return "fromB " + fromA();
}

console.log("b calls", fromA());
