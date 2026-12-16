// error: Type 'Set<string>' is not assignable to type 'Map<string, undefined>'.
const s = new Set<string>();
const m: Map<string, undefined> = s;
console.log(m.size);
