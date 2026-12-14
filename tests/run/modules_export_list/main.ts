import { double, Named, Pair } from "./lib";
import * as lib from "./lib";

const p = new Pair(1, 2);
const n: lib.Named = { name: lib.label };
const m: Named = n;
console.log(double(p.a + p.b), lib.double(5), m.name);
