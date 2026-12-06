// clear(o) sets o.v to undefined. tsc keeps the narrowing of o.v to boolean after the call; tsac
// discards it, so the condition reads o.v as a tagged value and converts undefined with ToBoolean.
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
