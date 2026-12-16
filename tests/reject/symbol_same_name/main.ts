// error: two symbols named 'KEY' as property names are not supported
import { A } from "./a";
import { B } from "./b";
console.log(new A() === undefined, new B() === undefined);
