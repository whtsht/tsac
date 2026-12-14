// error: Type 'number | undefined' is not assignable to type 'number'.
import { k } from "./lib.ts";

const items: (number | undefined)[] = [1, undefined];
if (items[k] !== undefined) {
  const n: number = items[k];
  console.log(n);
}
