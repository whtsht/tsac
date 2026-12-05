// error: Property 'y' is missing in type '{ x: number; }' but required in type 'Point'
// tsc: reject
interface Point {
  x: number;
  y: number;
}
const p: Point = { x: 1 };
console.log(p.x);
