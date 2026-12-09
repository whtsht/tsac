// error: Type 'string' is not assignable to type 'number'.
const s: string = "a";
class A {
  static a: number = s;
}
console.log(A.a);
