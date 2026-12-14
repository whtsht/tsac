import * as shapes from "./shapes.ts";
import * as unused from "./unused.ts";

console.log("main");
console.log(shapes.square(3), shapes.UNIT, shapes.name());
const sq: shapes.Square = { side: 2 };
console.log(shapes.area(sq));
