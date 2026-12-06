// error: Type 'Map<string, 1>' is not assignable to type 'Map<string, number>'.
const a = new Map<string, 1>();
const b: Map<string, number> = a;
console.log(b.size);
