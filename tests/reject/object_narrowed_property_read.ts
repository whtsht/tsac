// error: reading a property narrowed to 'Leaf' is not supported here
// tsc: accept
// clear(t) sets t.leaf to undefined, but tsc keeps the narrowing of t.leaf after the call
interface Leaf {
  v: number;
}
interface Tree {
  leaf: Leaf | undefined;
}
function clear(t: Tree): void {
  t.leaf = undefined;
}
const t: Tree = { leaf: { v: 1 } };
if (t.leaf !== undefined) {
  clear(t);
  console.log(t.leaf.v);
}
