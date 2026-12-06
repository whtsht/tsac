// error: Argument of type '(a: number, b: number, c: number[], d: number) => void' is not assignable to parameter of type '(value: number, index: number, array: number[]) => void'.
[1, 2].forEach((a: number, b: number, c: number[], d: number) => console.log(a + b + c.length + d));
