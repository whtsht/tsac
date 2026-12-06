// Classes without inheritance: properties, a constructor, methods and `this`
class Point {
  declare x: number;
  y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y);
  }

  move(dx: number, dy?: number): void {
    this.x += dx;
    this.y += dy ?? 0;
  }

  plus(other: Point): Point {
    return new Point(this.x + other.x, this.y + other.y);
  }
}

const p = new Point(3, 4);
console.log(p.x, p.y, p.length());
p.move(1);
p.move(1, 2);
console.log(p.x, p.y);
const q = p.plus(new Point(10, 20));
console.log(q.x, q.y, typeof q, q === p, q === q);
p.y = 100;
console.log(p.y);

// A class whose property refers to the class itself
class Node {
  declare val: number;
  declare next: Node | null;

  constructor(v: number) {
    this.val = v;
    this.next = null;
  }

  length(): number {
    if (this.next === null) {
      return 1;
    }
    return 1 + this.next.length();
  }
}

function makeList(n: number): Node | null {
  if (n === 0) {
    return null;
  }
  const e = new Node(n);
  e.next = makeList(n - 1);
  return e;
}

const list = makeList(5);
console.log((list as Node).length(), list === null);

// A class without a constructor or properties, and a property whose type accepts undefined
class Counter {
  count: number;
  label: string | undefined;

  constructor() {
    this.count = 0;
    this.bump();
  }

  bump(): number {
    this.count += 1;
    return this.count;
  }
}

class Empty {
  hello(): string {
    return "hello";
  }
}

const c = new Counter();
c.bump();
console.log(c.count, c.label, new Empty().hello());

// Instances in arrays and in values of type unknown
const points: Point[] = [new Point(1, 2), new Point(3, 4)];
let sum = 0;
for (const pt of points) sum += pt.x + pt.y;
console.log(sum);

function first(xs: unknown[]): unknown {
  return xs[0];
}

const u = first([new Point(7, 8)]);
console.log((u as Point).y);

// Properties assigned on every path, a property read before its assignment when its type accepts
// undefined, and `this` passed on once every property is assigned
class Pair {
  declare a: number;
  declare b: string;
  declare note: string | undefined;

  constructor(n: number) {
    console.log(this.note);
    if (n > 0) {
      this.a = n;
      this.b = "positive";
    } else {
      if (n < -100) throw new Error("too small");
      this.b = "other";
      this.a = 0;
    }
    register(this);
  }

  describe(): string {
    return this.b + " " + this.a + " " + this.twice();
  }

  twice(): number {
    return this.a * 2;
  }
}

const pairs: Pair[] = [];

function register(p: Pair): void {
  pairs.push(p);
}

console.log(new Pair(5).describe());
console.log(new Pair(-3).describe());
console.log(pairs.length);
