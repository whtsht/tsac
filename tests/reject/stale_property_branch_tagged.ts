// error: a condition must be of type 'boolean' (got 'boolean | undefined')
// tsc: accept
// clear(o) sets o.v to undefined. tsc keeps the narrowing of o.v to boolean after the call; tsac
// discards it, and a condition must be a boolean
interface O {
  v: boolean | undefined;
}
function clear(o: O): void {
  o.v = undefined;
}
const o: O = { v: true };
if (o.v !== undefined) {
  clear(o);
  if (o.v) console.log("t");
}
