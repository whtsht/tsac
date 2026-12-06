// error: 'new' is only supported with the built-in Map
// tsc: accept
const s = new Set<number>();
console.log(s.size);
