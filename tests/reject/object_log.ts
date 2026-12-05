// error: console.log arguments must be of a primitive type (got 'Point')
// tsc: accept
interface Point {
  x: number;
}
const p: Point = { x: 1 };
console.log(p);
