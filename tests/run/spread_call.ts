// A spread argument of a call is passed to the rest parameter of the function, as the elements of a new array.
class Acc {
  total: number = 0;
  add(...xs: number[]): number {
    for (const x of xs) this.total += x;
    return this.total;
  }
  static make(first: string, ...rest: string[]): string {
    return first + rest.length;
  }
}
class Sub extends Acc {
  label: string;
  constructor(label: string, ...xs: number[]) {
    super();
    this.label = label;
    this.add(...xs);
  }
}
const nums: number[] = [1, 2, 3];
const acc = new Acc();
console.log(acc.add(...nums), acc.add(10, ...nums));
console.log(Acc.make("a", ...["x", "y"]));
const sub = new Sub("s", ...nums);
console.log(sub.total, sub.label);
const f = (...xs: number[]): number => xs.length;
console.log(f(...nums), f(0, ...nums, ...nums));
function first<T>(a: T, ...rest: T[]): number {
  return rest.length;
}
console.log(first(1, ...nums), first("a", ...["b"]));
function forward(...xs: number[]): number {
  return f(...xs);
}
console.log(forward(...nums));
