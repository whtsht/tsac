// error: 'scaled' can read 'factor' before its declaration has run
import { scaled } from "./a.ts";

console.log(scaled(2));
