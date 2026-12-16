// error: Expected 0 type arguments, but got 1.
class C {
  m(x: number): number;
  m(x: string): string;
  m(x: number | string): number | string {
    return x;
  }
}
console.log(new C().m<number>(1));
