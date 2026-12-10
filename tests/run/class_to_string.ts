// Converting an instance of a class to a string calls the toString method of its class, or gives
// "[object Object]" (Object.prototype.toString)
class Plain {}

class Named {
  declare name: string;
  constructor(name: string) {
    this.name = name;
  }
  toString(): string {
    return "Named(" + this.name + ")";
  }
}

class Base {}

class Derived extends Base {
  override toString(): string {
    return "derived";
  }
}

class Counter {
  declare n: number;
  constructor() {
    this.n = 0;
  }
  toString(): string {
    this.n += 1;
    return "c" + this.n;
  }
}

const b: Base = new Derived();
console.log("r", "" + new Plain(), "x" + new Named("a"), b + "!", new Plain().toString(), b.toString());
let s = "s:";
s += new Named("b");
console.log(s);
const c = new Counter();
// Both operands are evaluated before either is converted
console.log(c + "/" + c.n);
const before = c.n;
const text = "" + c;
console.log(before, c.n, text);

class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  toString(): string {
    return "Box";
  }
}
console.log("box", "" + new Box(1), new Box("a").toString());
