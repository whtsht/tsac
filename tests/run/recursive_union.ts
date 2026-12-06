// A union type alias whose members refer to the alias. tsac uses the text of a type for the element type
// of an array literal, so printing the alias must end even in a program without errors.

type Tree = { k: "node"; children: Tree[] } | { k: "leaf"; value: number };

function sum(t: Tree): number {
  if (t.k === "leaf") return t.value;
  let total = 0;
  for (const c of t.children) total += sum(c);
  return total;
}

const leaves: Tree[] = [{ k: "leaf", value: 1 }, { k: "leaf", value: 2 }];
const tree: Tree = { k: "node", children: [{ k: "node", children: leaves }, { k: "leaf", value: 4 }] };
console.log(sum(tree), leaves.length);

// An alias that refers to itself through an optional property, and an alias of the alias
type List = { k: "cons"; head: number; tail: List } | { k: "nil" } | undefined;
type Same = List;
function length(l: Same): number {
  let n = 0;
  let cur: List = l;
  while (cur !== undefined && cur.k === "cons") {
    n += 1;
    cur = cur.tail;
  }
  return n;
}
const list: Same = { k: "cons", head: 1, tail: { k: "cons", head: 2, tail: { k: "nil" } } };
const lists: List[] = [list, undefined];
console.log(length(list), length(undefined), lists.length);
