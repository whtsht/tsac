// Overload resolution skips a signature that does not take the call's type arguments.
class C {
  m(x: number): number | string;
  m<T>(x: T): T;
  m(x: unknown): unknown {
    return x;
  }
}
const c = new C();
const b: number = c.m<number>(2);
console.log(b + 1);
console.log(c.m(1));
