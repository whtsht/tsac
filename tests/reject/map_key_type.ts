// error: Map keys must be of type 'string' or 'number' (got 'boolean')
// tsc: accept
const m = new Map<boolean, number>();
console.log(m.size);
