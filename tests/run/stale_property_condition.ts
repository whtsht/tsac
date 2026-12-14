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
