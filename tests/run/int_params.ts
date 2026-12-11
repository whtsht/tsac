// Parameters that range analysis stores as int32_t must behave as doubles. Each function creates a
// function value, so that it is not inlined and its parameters are parameters of a C function.

function next(x: number): number {
  const zero = (): number => 0;
  return x + 1 + zero();
}
console.log("next", next(1), next(2.5));

// The sign of zero passes through a parameter
function inverse(x: number): number {
  const zero = (): number => 0;
  return 1 / x + zero();
}
console.log("inverse", inverse(2), inverse(-0));

// An assignment in the body is a value of the parameter
function halve(x: number): number {
  const zero = (): number => 0;
  x = x / 2;
  return x + zero();
}
console.log("halve", halve(3));

// Recursion that leaves the range of int32_t
function climb(n: number, steps: number): number {
  return steps === 0 ? n : climb(n + 1, steps - 1);
}
console.log("climb", climb(2147483640, 20), climb(0, 5));

// Recursion that counts down to zero
function depth(n: number): number {
  return n === 0 ? 0 : 1 + depth(n - 1);
}
console.log("depth", depth(6));

// A virtual call passes its arguments to every method of the slot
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

// The arguments of new are passed to the constructor after the object
class Point {
  x: number;
  constructor(x: number) {
    const zero = (): number => 0;
    this.x = x + 1 + zero();
  }
}
console.log("point", new Point(1).x, new Point(0.5).x);

// Parameters of arrow functions are not tracked
const twice = (v: number): number => v * 2;
console.log("arrow", twice(3), twice(0.25));

// An array index passed as a parameter
function at(xs: number[], i: number): number {
  const zero = (): number => 0;
  return (xs[i] as number) + i + zero();
}
const xs = [10, 20, 30];
console.log("at", at(xs, 0), at(xs, 2));
