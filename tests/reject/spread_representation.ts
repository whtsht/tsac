// error: Spreading an array of 'string' into an array of 'number | string' is not supported
const names: string[] = ["a"];
const mixed: (string | number)[] = [1, ...names];
console.log(mixed.length);
