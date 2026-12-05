// error: reading a property narrowed to 'Leaf' is not supported here
// tsc: accept
// other and t are the same object, so the write sets t.leaf to undefined; tsc keeps the narrowing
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
