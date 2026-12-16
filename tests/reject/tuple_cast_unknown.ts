// error: 'as' to a tuple type is only supported from that tuple type or an array literal
const u: unknown = [1, "a"];
const t = u as [string, number];
console.log(t.length);
