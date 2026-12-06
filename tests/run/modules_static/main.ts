import { Square } from "./shapes.ts";
import * as shapes from "./shapes.ts";

class Big extends Square {
  constructor() {
    super(10);
  }
}

console.log(Square.area(Square.unit()), shapes.Square.area(new Big()), shapes.Square.unit().side);
