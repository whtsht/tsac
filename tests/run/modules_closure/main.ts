// Function values created in one module and called in another
import { double, each, scaler } from "./lib.ts";
import * as lib from "./lib.ts";

const s = scaler(2);
each([1, 2], (x) => console.log("each", s(x), double(x)));
console.log(lib.double(21), lib.scaler(1)(1));
