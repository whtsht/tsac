// A namespace import: calls of the exported functions and reads of the exported constants through it.
// The module is evaluated before main.ts, as with named imports, and an unused namespace import does
// not cause its module to be evaluated.
import * as shapes from "./shapes.ts";
import * as unused from "./unused.ts";

console.log("main");
console.log(shapes.square(3), shapes.UNIT, shapes.name());
const sq: shapes.Square = { side: 2 };
console.log(shapes.area(sq));
