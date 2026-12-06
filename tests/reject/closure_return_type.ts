// error: Type 'string' is not assignable to type 'number'.
const f: (x: number) => number = (x) => "a" + x;
console.log(f(1));
