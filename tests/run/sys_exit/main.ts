// The code given to exit is truncated and its low 8 bits are the exit status; earlier output is written
// exit: 7
import { exit } from "../../../src/sys.ts";

console.log("before");
exit(263.9);
console.log("after");
