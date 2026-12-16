// error: Argument of type '1' is not assignable to parameter of type 'string'.
const s = new Set<string>();
s.add(1);
console.log(s.size);
