import { Shape } from "./shape.ts";
import * as shapes from "./shape.ts";

function area(s: shapes.Shape): number {
  return s.area();
}

const s = new Shape(2, 3);
console.log(s.area(), area(s), shapes.unit().area());
