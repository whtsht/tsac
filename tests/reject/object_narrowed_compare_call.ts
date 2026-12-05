// error: reading a property narrowed to 'Leaf' is not supported here
// tsc: accept
// t.leaf is read before clearLeaf(t) sets it to undefined, so the comparison is true while t.leaf is
// undefined afterwards; tsc narrows t.leaf to Leaf
interface Leaf {
  v: number;
}
interface Tree {
  leaf: Leaf | undefined;
}
function clearLeaf(t: Tree): undefined {
  t.leaf = undefined;
  return undefined;
}
const t: Tree = { leaf: { v: 1 } };
if (t.leaf !== clearLeaf(t)) {
  console.log(t.leaf.v);
}
