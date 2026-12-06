// error: classes cannot be used as values (only 'new A(...)' and calls of static methods
class A {}
const c = A;
console.log(typeof c);
