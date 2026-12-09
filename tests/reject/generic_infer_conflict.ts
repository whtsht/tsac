// error: the type argument for 'T' is inferred as both 'A' and 'B' (tsac does not infer a common type)
function pick<T>(a: T, b: T): T {
  return a;
}
class Box<A, B> {
  declare a: A;
  declare b: B;
  constructor(a: A, b: B) {
    this.a = a;
    this.b = b;
  }
  either(): A {
    return pick(this.a, this.b);
  }
}
console.log("declared");
