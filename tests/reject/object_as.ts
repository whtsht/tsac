// error: 'as' with object or Map types is not supported yet
// tsc: accept
interface Point {
  x: number;
}
const u: unknown = { x: 1 };
const p = u as Point;
console.log(p.x);
