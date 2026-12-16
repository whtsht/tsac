function identity<T>(x: T): T {
  return x;
}
function second<T, U = string>(x: T, y: U): U {
  return y;
}
function make<T>(): T[] {
  return [];
}
function cast<T>(x: unknown): T {
  return x as T;
}
class Holder {
  declare tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  pick<T>(x: T): T {
    return x;
  }
  second<A, B = number>(a: A, b: B): B {
    return b;
  }
}
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  map<U>(f: (v: T) => U): Box<U> {
    return new Box<U>(f(this.value));
  }
}

console.log(identity<number>(1), identity<string>("a"));
console.log("second", second<number>(1, "x"), second<number, boolean>(2, true));
const xs = make<number>();
xs.push(3);
console.log(xs.length, xs[0]);
console.log(cast<number>(5) + 1);
const h = new Holder("h");
console.log("pick", h.pick<string>("p"), h.second<string>("a", 2), h.second<string, string>("a", "b"));
console.log(new Box<number>(2).map<string>((v) => "n" + v).value);
console.log(identity<number[]>([1])[0], identity<number[]>([7])[0]);

const a = 1;
const b = 2;
const c = 3;
console.log(a < b && b > c);
console.log(a < b, b > c);
