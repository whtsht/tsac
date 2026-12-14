// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
type Holder = { items: number[] };
function reset(h: Holder): void {
  h.items = [];
}
const h: Holder = { items: [1] };
if (h.items[0] !== undefined) {
  reset(h);
  console.log(h.items[0] + 1);
}
