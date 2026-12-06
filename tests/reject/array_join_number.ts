// error: join is only supported on arrays of strings
// tsc: accept
const ns: number[] = [1, 2];
console.log(ns.join());
