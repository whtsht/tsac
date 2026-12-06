// error: Object is possibly 'undefined'.
// tsc: accept
// other and t are the same object, so the write sets t.leaf to undefined. tsc keeps the narrowing of
// t.leaf; tsac discards the narrowings of all properties named leaf at the write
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
