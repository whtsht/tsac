// error: 'as' with object or Map types is not supported yet
const u: unknown = new Map<string, number>();
const m = u as Map<string, number>;
console.log(m.size);
