// error: classes cannot be used as values (only 'new A(...)' is supported)
class A {}
const c = A;
console.log(typeof c);
