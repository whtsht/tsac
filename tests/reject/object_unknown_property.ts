// error: Property 'z' does not exist on type 'Point'.
interface Point {
  x: number;
}
const p: Point = { x: 1 };
console.log(p.z);
