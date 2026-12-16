// error: Block-scoped variable 'K' used before its declaration.
class C {
  [K](): number {
    return 1;
  }
}
const K = Symbol();
console.log(new C()[K]());
