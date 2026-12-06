// error: Type '(x: string) => number' is not assignable to type '(x: number) => number'.
const f: (x: number) => number = (x: string) => x.length;
console.log(f(1));
