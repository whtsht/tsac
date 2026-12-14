// error: Object is possibly 'undefined'.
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
