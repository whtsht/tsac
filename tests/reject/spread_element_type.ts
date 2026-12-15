// error: Type 'string' is not assignable to type 'number'.
const names: string[] = ["a"];
const xs: number[] = [...names];
console.log(xs.length);
