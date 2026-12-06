// error: Argument of type '"x"' is not assignable to parameter of type 'number'.
// tsc: reject
const m = new Map<string, number>();
m.set("a", "x");
