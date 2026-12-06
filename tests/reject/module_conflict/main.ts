// error: Import declaration conflicts with local declaration of 'value'.
// tsc: reject
import { value } from "./lib.ts";

const value = 2;
console.log(value);
