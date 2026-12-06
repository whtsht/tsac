// error: Map keys must be of type 'string' or 'number' (got 'boolean')
const m = new Map<boolean, number>();
console.log(m.size);
