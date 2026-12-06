// error: Object is possibly 'undefined'.
// tsc: accept
// clear(t) sets t.leaf to undefined. tsc keeps the narrowing of t.leaf after the call; tsac discards it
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
