function next(x: number): number {
  const zero = (): number => 0;
  return x + 1 + zero();
}
console.log("next", next(1), next(2.5));

function inverse(x: number): number {
  const zero = (): number => 0;
  return 1 / x + zero();
}
console.log("inverse", inverse(2), inverse(-0));

function halve(x: number): number {
  const zero = (): number => 0;
  x = x / 2;
  return x + zero();
}
console.log("halve", halve(3));

function climb(n: number, steps: number): number {
  return steps === 0 ? n : climb(n + 1, steps - 1);
}
console.log("climb", climb(2147483640, 20), climb(0, 5));

function depth(n: number): number {
  return n === 0 ? 0 : 1 + depth(n - 1);
}
console.log("depth", depth(6));

class Shape {
  scale(k: number): number {
    const zero = (): number => 0;
    return k * 2 + zero();
  }
}
class Square extends Shape {
  override scale(k: number): number {
    const zero = (): number => 0;
    return k * k + zero();
  }
}
const shapes: Shape[] = [new Shape(), new Square()];
for (const s of shapes) console.log("scale", s.scale(1.5), s.scale(3));
console.log("direct", new Square().scale(4));

class Point {
  x: number;
  constructor(x: number) {
    const zero = (): number => 0;
    this.x = x + 1 + zero();
  }
}
console.log("point", new Point(1).x, new Point(0.5).x);

const twice = (v: number): number => v * 2;
console.log("arrow", twice(3), twice(0.25));

function at(xs: number[], i: number): number {
  const zero = (): number => 0;
  return (xs[i] as number) + i + zero();
}
const xs = [10, 20, 30];
console.log("at", at(xs, 0), at(xs, 2));

class Board {
  placed: number[];
  constructor() {
    this.placed = [];
  }
  place(c: number): number {
    const zero = (): number => 0;
    this.placed.push(c);
    if (c === 7) {
      return c + zero();
    }
    return this.place(c + 1) + zero();
  }
  count(n: number): number {
    let total = 1;
    if (n !== 0) {
      const n1 = n - 1;
      for (let i = n1; i >= 0; i -= 1) total += this.count(n1) + i;
    }
    return total;
  }
}
const board = new Board();
console.log("recursion", board.place(0), board.placed.length, board.count(4));

function limited(x: number, y: number): number {
  const zero = (): number => 0;
  let out = 0;
  if (x < 3) out += x;
  else out += x * 0.5;
  if (!(y >= 10)) return out + y + zero();
  if (x > y && y !== 10) out -= y;
  return out + zero();
}
console.log("limited", limited(1, 4), limited(9, 12), limited(5, 10), limited(20, 11));

function reassigned(x: number): number {
  const zero = (): number => 0;
  if (x === 1) x = 0.5;
  return x + zero();
}
console.log("reassigned", reassigned(1), reassigned(2));
