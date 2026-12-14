// error: the type argument for 'R' cannot be inferred from the arguments (tsc infers 'unknown'); zelk requires it to appear in the type of an argument other than an arrow function with unannotated parameters
function apply<A, R>(x: A, f: (a: A) => R): R {
  return f(x);
}
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  same(): boolean {
    return apply(this.value, (v) => v === this.value);
  }
}
console.log("declared");
