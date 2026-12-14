// error: type-only namespace imports are not supported
import type * as ns from "./lib.ts";

const n: ns.T = 1;
console.log(n);
