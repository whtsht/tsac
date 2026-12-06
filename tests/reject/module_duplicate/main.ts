// error: Duplicate identifier 'value'.
// tsc: reject
import { value } from "./lib.ts";
import { value } from "./other.ts";

console.log(value);
