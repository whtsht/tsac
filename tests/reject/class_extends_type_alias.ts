// error: 'T' only refers to a type, but is being used as a value here.
type T = { x: number };
class A extends T {}
console.log(typeof new A());
