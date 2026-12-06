// error: Type 'number | undefined' is not assignable to type 'number'.
// tsc: reject
// tsc narrows `items[k]` for a constant k, but an imported const is not a constant reference.
import { k } from "./lib.ts";

const items: (number | undefined)[] = [1, undefined];
if (items[k] !== undefined) {
  const n: number = items[k];
  console.log(n);
}
