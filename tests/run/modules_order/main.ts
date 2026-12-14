import { T } from "./types_only.ts";
import { unused } from "./unused.ts";
import {} from "./empty.ts";
import { a, fromA } from "./a.ts";
import { shadowed } from "./shadowed.ts";
import { c } from "./c.ts";
import { onlyInFunction } from "./in_function.ts";

function neverCalled(): number {
  return onlyInFunction();
}

function useParam(shadowed: number): number {
  return shadowed + 1;
}

const t: T = { n: a };
console.log("main", t.n, c, fromA(), useParam(1));
