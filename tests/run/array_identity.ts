// === and !== on arrays compare references: two arrays with the same elements are different values.
const a = [1, 2];
const b = a;
const c = [1, 2];
console.log(a === b, a === c, a !== c, b !== a);
const nested: number[][] = [a, c];
console.log(nested[0] === a, nested[1] === a);
const empty: string[] = [];
const empty2: string[] = [];
console.log(empty === empty2);
b.push(3);
console.log(a === b, a.length);

// Comparing with a union narrows the union to the array type
const found: number[] | undefined = nested.length > 1 ? c : undefined;
if (found === c) console.log(found.length);
function pick(n: number): number[] | string | undefined {
  if (n === 0) return a;
  if (n === 1) return "s";
  return undefined;
}
for (const n of [0, 1, 2]) {
  const v = pick(n);
  console.log(v === a, v !== a, v === c);
}

function same(x: number[], y: number[]): boolean {
  return x === y;
}
console.log(same(a, b), same(a, c));

switch (found) {
  case a:
    console.log("a");
    break;
  case c:
    console.log("c");
    break;
  default:
    console.log("other");
}
