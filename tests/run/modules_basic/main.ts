// Imported functions, constants and types; two modules that import each other's functions; functions
// and types of the same name in different modules; a parameter that shadows an imported name; one
// module imported through two specifiers.

import { isEven } from "./even.ts";
import { isOdd } from "./sub/../odd.ts";
import { area, distance2, who } from "./geometry.ts";
import { ORIGIN, Point, Shape } from "./types.ts";
import { bump } from "./counter.ts";

interface Entry {
  id: number;
}

function helper(): string {
  return "main";
}

function twice(area: number): number {
  return area * 2;
}

const shapes: Shape[] = [{ k: "circle", r: 2 }, { k: "rect", w: 3, h: 4 }];
for (const s of shapes) console.log(area(s));
const p: Point = { x: 3, y: 4 };
console.log(distance2(p), ORIGIN.x, twice(5));
console.log(isEven(10), isOdd(7), isEven(3));
const e: Entry = { id: 7 };
console.log("|", helper(), who(), e.id);
bump("a");
bump("b");
console.log(bump("a"), bump("c"));
