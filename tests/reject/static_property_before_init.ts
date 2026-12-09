// error: Property 'b' is used before its initialization.
class A {
  static a = A.b;
  static b = 1;
}
console.log(A.a);
