// error: the array is reached through a property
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
