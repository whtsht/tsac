// error: Module '"./lib.ts"' declares 'hidden' locally, but it is not exported.
// tsc: reject
import { hidden } from "./lib.ts";

console.log(hidden);
