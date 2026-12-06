// The order in which modules are evaluated. Import declarations whose names are not referenced as
// values are removed (types_only.ts, unused.ts and shadowed.ts are not evaluated); `import {}` is kept.
// a.ts and b.ts import each other: b.ts is evaluated first and can call the functions of a.ts.
// c.ts is imported twice and evaluated once. in_function.ts is referenced only in a function that is
// never called, which keeps its import declaration.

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
