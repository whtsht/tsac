// error: declaration merging of interfaces is not supported
// tsc: accept
interface P {
  x: number;
}
interface P {
  y: number;
}
const p: P = { x: 1, y: 2 };
console.log(p.x + p.y);
