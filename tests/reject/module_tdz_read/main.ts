// error: 'a' is read before the module that declares it has been evaluated
import { a } from "./a.ts";

console.log(a);
