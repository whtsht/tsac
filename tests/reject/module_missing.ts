// error: Cannot find module './missing.ts'.
// tsc: reject
import { value } from "./missing.ts";

console.log(value);
