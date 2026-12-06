// error: Cannot invoke an object which is possibly 'undefined'.
let f: ((x: number) => number) | undefined = undefined;
if (Math.abs(-1) > 0) f = (x) => x;
console.log(f(1));
