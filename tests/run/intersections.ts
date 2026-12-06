// Intersections that select members of a discriminated union, including one in an interface declared
// before the union, so that the members' properties are resolved later.

interface Holder {
  e: Shape & { kind: "circle" };
}

type Shape =
  | { kind: "circle"; r: number }
  | { kind: "rect"; w: number; h: number }
  | { kind: "square"; w: number };

type Sized = Shape & { kind: "rect" } | Shape & { kind: "square" };

function area(s: Shape & { kind: "rect" }): number {
  return s.w * s.h;
}

function side(s: Sized): number {
  return s.w;
}

function describe(s: Shape): string {
  switch (s.kind) {
    case "circle":
      return "circle " + circ(s);
    case "rect":
      return "rect " + area(s);
    case "square":
      return "square " + side(s);
  }
}

function circ(s: Shape & { kind: "circle" }): number {
  const h: Holder = { e: s };
  return h.e.r * 2;
}

const shapes: Shape[] = [{ kind: "circle", r: 1 }, { kind: "rect", w: 2, h: 3 }, { kind: "square", w: 4 }];
for (const s of shapes) console.log(describe(s));
const r: Shape & { kind: "rect" } = { kind: "rect", w: 5, h: 6 };
const back: Shape = r;
console.log(area(r), describe(back));
