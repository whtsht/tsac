// error: is not assignable to type 'number'.
// tsc: reject
type Line = { from: { x: number }; to: { x: number } };
const l: Line = { from: { x: 1 }, to: { x: "2" } };
console.log(l.from.x);
