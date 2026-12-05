// error: is missing the following properties from type 'Box': y, z
// tsc: reject
type Box = { x: number; y: number; z: number };
function f(b: Box): number {
  return b.x;
}
console.log(f({ x: 1 }));
