// error: 'a' is read before the module that declares it has been evaluated
// tsc: accept
// main.ts imports a.ts, which imports b.ts, which imports a.ts: b.ts is evaluated before a.ts and reads
// a before its declaration has run (Deno throws a ReferenceError).
import { a } from "./a.ts";

console.log(a);
