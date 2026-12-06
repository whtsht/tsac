// error: 'as' with object types other than classes, or with Map types, is not supported yet
interface Point {
  x: number;
}
const u: unknown = { x: 1 };
const p = u as Point;
console.log(p.x);
