// error: Cannot assign to 'size' because it is a read-only property.
// tsc: reject
const m = new Map<string, number>();
m.size = 1;
