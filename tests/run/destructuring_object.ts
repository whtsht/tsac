// An object pattern reads the properties in order; a default value applies to an undefined property.
class Point {
  x: number;
  y: number;
  label: string | undefined;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
    this.label = undefined;
  }
  get sum(): number {
    stats.reads += 1;
    return this.x + this.y;
  }
}
const stats = { reads: 0 };

const { x, y } = new Point(1, 2);
console.log("class", x, y);

const { x: px, y: py = 99, label = "none" } = new Point(3, 4);
console.log("rename and default", px, py, label);

const { sum } = new Point(5, 6);
console.log("getter", sum, stats.reads);

const { sum: s2 = 0 } = new Point(7, 8);
console.log("getter with default is read once", s2, stats.reads);

const literal = { a: 1, b: { c: "deep", d: [1, 2, 3] } };
const { a, b: { c, d: [d0, , d2] } } = literal;
console.log("nested", a, c, d0, d2);

const { length } = [1, 2, 3];
console.log("array length", length);

let { a: la, b: lb } = { a: 1, b: 2 };
la = lb + 10;
console.log("let", la, lb);

type Options = { name: string; size: number | undefined };
function describe({ name, size = 10 }: Options): string {
  return name + ":" + size;
}
console.log("parameter", describe({ name: "n", size: undefined }), describe({ name: "m", size: 3 }));

const sumAll = ([k, v]: number[], { scale }: { scale: number }): number => ((k ?? 0) + (v ?? 0)) * scale;
console.log("arrow parameters", sumAll([1, 2], { scale: 3 }));

const labels: string[] = [];
[{ id: 1, text: "one" }, { id: 2, text: "two" }].forEach(({ id, text }) => {
  labels.push(text + id);
});
console.log("arrow parameter of forEach", labels.join(","));

class Box {
  total: number;
  constructor({ w, h = 2 }: { w: number; h: number | undefined }, [extra = 0]: number[]) {
    this.total = w * h + extra;
  }
  area([w, h]: number[]): number {
    return (w ?? 0) * (h ?? 0);
  }
}
console.log(
  "constructor and method",
  new Box({ w: 3, h: undefined }, []).total,
  new Box({ w: 3, h: 4 }, [1]).total,
);
console.log("method", new Box({ w: 1, h: 1 }, []).area([2, 5]));

function restParameter(...[first, second]: number[]): number {
  return (first ?? 0) * 10 + (second ?? 0);
}
console.log("rest parameter pattern", restParameter(4, 2));
