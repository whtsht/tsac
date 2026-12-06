// error: Module '"./lib.ts"' has no exported member 'missing'.
// tsc: reject
import { missing } from "./lib.ts";

console.log(missing);
