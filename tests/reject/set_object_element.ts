// error: Set elements must be of type 'string' or 'number' (got '{ a: number; }')
const s = new Set<{ a: number }>();
console.log(s.size);
