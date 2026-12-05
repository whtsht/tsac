// error: types '1' and '2' have no overlap
// tsc: reject
// tsc narrows o.k by the comparison and keeps the narrowing after the call
function touch(o: { k: number }): void {
  o.k = 2;
}
function f(o: { k: number }): void {
  if (o.k === 1) {
    touch(o);
    if (o.k === 2) console.log("two");
  }
}
f({ k: 1 });
