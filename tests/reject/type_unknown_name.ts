// error: Cannot find name 'Pointt'.
// tsc: reject
interface Point {
  x: number;
}
const p: Pointt = { x: 1 };
console.log(p.x);
