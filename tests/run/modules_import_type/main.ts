import type { Point, Shape } from "./types";
import type {} from "./empty";
import { makePoint } from "./values";

function describe(p: Point, s: Shape | null): string {
  return s === null ? "point " + p.x + "," + p.y : s.name;
}

console.log(describe(makePoint(), null));
