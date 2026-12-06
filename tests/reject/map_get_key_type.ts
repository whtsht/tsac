// error: Argument of type '1' is not assignable to parameter of type 'string'.
// tsc: reject
const m = new Map<string, number>();
console.log(m.get(1));
