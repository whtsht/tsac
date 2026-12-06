// error: Argument of type '(1 | 2)[]' is not assignable to parameter of type 'number[]'.
// tsc: accept
const a: number[] = [1];
const b: (1 | 2)[] = [2];
console.log(a.concat(b).length);
