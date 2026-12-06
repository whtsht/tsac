// Static methods: calls through the class name, inheritance by derived classes, hiding, and calls from
// instance methods, constructors and other static methods

class Vec {
  declare x: number;
  declare y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  static origin(): Vec {
    return new Vec(0, 0);
  }

  static of(x: number, y?: number): Vec {
    return new Vec(x, y === undefined ? x : y);
  }

  static sum(a: Vec, b: Vec): Vec {
    return new Vec(a.x + b.x, a.y + b.y);
  }

  static kind(): string {
    return "vec";
  }

  plus(other: Vec): Vec {
    return Vec.sum(this, other);
  }

  describe(): string {
    return Vec.kind() + "(" + this.x + ", " + this.y + ")";
  }
}

class Vec3 extends Vec {
  declare z: number;

  constructor(x: number, y: number, z: number) {
    super(x, y);
    this.z = z;
  }

  // Hides Vec.kind; static methods are not called through an instance, so Vec.kind still gives "vec"
  static override kind(): string {
    return "vec3";
  }

  static unit(): Vec3 {
    return new Vec3(1, 1, 1);
  }
}

console.log("vec", Vec.origin().describe(), Vec.of(2).describe(), Vec.of(2, 3).describe());
console.log(Vec.of(1).plus(Vec.of(2, 5)).describe());
console.log("kind", Vec3.kind(), Vec.kind(), Vec3.unit().describe(), Vec3.unit().z);
// A static method is inherited
console.log("inherited", Vec3.origin().describe(), Vec3.sum(Vec3.unit(), Vec.of(1)).describe());

// A static method named like an instance method
class Counter {
  declare n: number;
  constructor() {
    this.n = Counter.start();
  }
  static start(): number {
    return 10;
  }
  start(): number {
    this.n += 1;
    return this.n;
  }
}
const c = new Counter();
console.log(c.start(), c.start(), Counter.start());

// Recursion through static methods
class MathUtil {
  static fib(n: number): number {
    return n < 2 ? n : MathUtil.fib(n - 1) + MathUtil.fib(n - 2);
  }
}
console.log(MathUtil.fib(20));
