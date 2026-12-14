// error: Object is possibly 'undefined'.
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
