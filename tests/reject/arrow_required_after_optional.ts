// error: A required parameter cannot follow an optional parameter.
const f = (a?: number, b: number): number => b;
console.log(f(1, 2));
