// error: Type 'boolean' is not assignable to type 'T'.
function apply<T>(x: T, f: (a: T) => T): T {
  return f(x);
}
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  check(): T {
    return apply(this.value, (v) => v === this.value);
  }
}
console.log("declared");
