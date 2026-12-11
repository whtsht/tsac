// Calls of small functions, which the optimizer expands in place

class Trace {
  s: string;
  constructor() {
    this.s = "";
  }
}

const trace = new Trace();

function note(s: string, v: number): number {
  trace.s += s;
  return v;
}

function firstNegative(xs: number[]): number {
  for (const x of xs) {
    if (x < 0) return x;
  }
  return 0;
}

function twice(n: number): number {
  return n + n;
}

function quad(n: number): number {
  return twice(twice(n));
}

function sub(a: number, b: number): number {
  return a - b;
}

function greet(name: string, greeting?: string): string {
  return (greeting ?? "hello") + " " + name;
}

function fact(n: number): number {
  return n <= 1 ? 1 : n * fact(n - 1);
}

function report(n: number): void {
  if (n > 2) {
    console.log("big", n);
    return;
  }
  console.log("small", n);
}

function kind(n: number): string {
  switch (n) {
    case 0:
      return "zero";
    case 1:
      return "one";
    default:
      return "many";
  }
}

class Vec {
  x: number;
  y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  minus(o: Vec): Vec {
    return new Vec(this.x - o.x, this.y - o.y);
  }
}

class Clamped {
  v: number;
  constructor(v: number) {
    this.v = 0;
    if (v < 0) return;
    this.v = v;
  }
}

class Shape {
  area(_scale: number): number {
    return 0;
  }
}

class Square extends Shape {
  side: number;
  constructor(side: number) {
    super();
    this.side = side;
  }
  override area(): number {
    return this.side * this.side;
  }
}

console.log(firstNegative([3, 1, -4, -1]), firstNegative([2, 7]));
console.log(quad(3), twice(2) + twice(5));
console.log(sub(note("a", 10), note("b", 3)), trace.s);
console.log(greet("tsac") + ", " + greet("tsac", "hi"));
console.log(fact(5));
report(1);
report(3);
console.log(kind(0) + " " + kind(1) + " " + kind(7));
const p = new Vec(5, 7).minus(new Vec(1, 2)).minus(new Vec(1, 1));
console.log(p.x, p.y);
console.log(new Clamped(-3).v, new Clamped(4).v);
const s: Shape = new Square(3);
trace.s = "";
console.log(s.area(note("c", 2)), trace.s);
