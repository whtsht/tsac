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
let n = 0;
if (t.leaf !== undefined) {
  while (n < 2) {
    console.log(t.leaf.v);
    clear(t);
    n++;
  }
}
