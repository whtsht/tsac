// error: Object is possibly 'undefined'.
interface Leaf {
  v: number;
}
interface Tree {
  leaf: Leaf | undefined;
}
const t: Tree = { leaf: { v: 1 } };
const other: Tree = t;
if (t.leaf !== undefined) {
  other.leaf = undefined;
  console.log(t.leaf.v);
}
