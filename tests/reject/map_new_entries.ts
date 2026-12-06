// error: 'new Map(...)' is only supported with a Map to copy
// tsc: accept
const m = new Map<string, number>([["a", 1]]);
console.log(m.size);
