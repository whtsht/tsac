// error: Spread syntax is only supported on arrays, but the type is 'Map<string, number>'.
const m = new Map<string, number>();
const entries = [...m];
console.log(entries.length);
