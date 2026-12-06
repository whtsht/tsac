// error: iterating a Map is only supported with the destructuring
const m = new Map<string, number>();
for (const e of m) console.log(e.length);
