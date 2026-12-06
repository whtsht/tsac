// error: a call to a user-defined function or a write to a property with the same name may have replaced the array
// tsc: accept
// reset(h) replaces h.items, but tsc keeps the narrowing of h.items[0] after the call
type Holder = { items: number[] };
function reset(h: Holder): void {
  h.items = [];
}
const h: Holder = { items: [1] };
if (h.items[0] !== undefined) {
  reset(h);
  console.log(h.items[0] + 1);
}
