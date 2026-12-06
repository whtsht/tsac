// error: 'scaled' can read 'factor' before its declaration has run
// tsc: accept
// b.ts is evaluated before a.ts and calls a function of a.ts that reads a constant of a.ts.
import { scaled } from "./a.ts";

console.log(scaled(2));
