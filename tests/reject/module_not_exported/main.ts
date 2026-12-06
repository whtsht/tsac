// error: Module '"./lib.ts"' declares 'hidden' locally, but it is not exported.
import { hidden } from "./lib.ts";

console.log(hidden);
