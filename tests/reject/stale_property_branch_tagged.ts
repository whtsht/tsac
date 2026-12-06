// error: reading a property narrowed to 'boolean' is not supported here
// tsc: accept
// A property of type boolean | undefined is not stored as a C bool: clear(o) has set o.v to
// undefined, which the condition would have to test as a boolean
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
