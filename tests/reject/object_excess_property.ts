// error: Object literal may only specify known properties, and 'z' does not exist in type 'Point'
// tsc: reject
interface Point {
  x: number;
  y: number;
}
const p: Point = { x: 1, y: 2, z: 3 };
console.log(p.x);
