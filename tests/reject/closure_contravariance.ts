// error: Type '(x: number | string) => void' is not assignable to type '(x: number) => void'.
const f: (x: number | string) => void = (x) => console.log(typeof x);
const g: (x: number) => void = f;
g(1);
