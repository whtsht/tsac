// error: 'as' with function types is not supported yet
const u: unknown = 1;
const f = u as () => number;
console.log(f());
