// A type parameter in an object literal type of a generic function's signature is replaced by the type argument.
function mk<T, U>(x: T, y: U): { x: T; y: U } {
  return { x: x, y: y };
}

const o = mk(1, "s");
console.log(o.x);
console.log(o.y);
const p = mk<number, string>(2, "t");
console.log(p.x + 1, p.y + "!");

function get<T>(o: { v: T }): T {
  return o.v;
}

console.log(get<number>({ v: 3 }) + 1);

function wrap<T>(x: T): { v: T; inner: { w: T } }[] {
  return [{ v: x, inner: { w: x } }];
}

const a = wrap(4);
console.log(a[0]!.v + 1, a[0]!.inner.w * 2);
