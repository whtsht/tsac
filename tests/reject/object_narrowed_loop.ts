// error: Object is possibly 'undefined'.
// tsc: accept
// The second iteration reads t.leaf after clear(t). tsc keeps the narrowing made before the loop;
// tsac discards it at the call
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
