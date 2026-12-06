// error: 'keys()' is only supported as the iterated expression of for-of
// tsc: accept
const m = new Map<string, number>();
const k = m.keys();
console.log(typeof k);
