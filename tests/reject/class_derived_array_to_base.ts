// error: Type 'B[]' is not assignable to type 'A[]'.
class A {}
class B extends A {}
const bs: B[] = [new B()];
const as: A[] = bs;
console.log(as.length);
