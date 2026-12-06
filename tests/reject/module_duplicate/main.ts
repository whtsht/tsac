// error: Duplicate identifier 'value'.
import { value } from "./lib.ts";
import { value } from "./other.ts";

console.log(value);
