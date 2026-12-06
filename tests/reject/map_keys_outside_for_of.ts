// error: 'keys()' is only supported as the iterated expression of for-of
const m = new Map<string, number>();
const k = m.keys();
console.log(typeof k);
