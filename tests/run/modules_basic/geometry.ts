import { ORIGIN, Point, Shape } from "./types.ts";

interface Entry {
  name: string;
}

function helper(): string {
  return "geometry";
}

export function area(s: Shape): number {
  switch (s.k) {
    case "circle":
      return 3 * s.r * s.r;
    case "rect":
      return s.w * s.h;
  }
}

export function distance2(p: Point): number {
  const dx = p.x - ORIGIN.x;
  const dy = p.y - ORIGIN.y;
  return dx * dx + dy * dy;
}

export function who(): string {
  const e: Entry = { name: helper() };
  return e.name;
}
