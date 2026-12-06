// error: 'new Map(...)' is only supported with a Map to copy
const m = new Map<string, number>([["a", 1]]);
console.log(m.size);
