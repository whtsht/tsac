// error: Type 'number' is not assignable to type '{ m(x: number): string; }'.
const n: number = 1;
const a: { m(x: number): string } = n;
console.log(a.m(1));
