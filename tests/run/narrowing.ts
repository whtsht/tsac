// Narrowing through aliased conditions and assignments, in the cases where tsc does not narrow
// and in the cases where narrowing changes no accepted program.
function assignedLater(x: number): void {
  // x is assigned in the function, so the alias does not narrow it
  const c = x === 1;
  if (c) {
    if (x === 2) console.log("two");
  }
  x = 3;
  console.log("x", x);
}
assignedLater(1);
assignedLater(2);

// Six levels of aliases: tsc stops inlining after five
let y = 1;
const c1 = y === 1;
const c2 = c1;
const c3 = c2;
const c4 = c3;
const c5 = c4;
const c6 = c5;
if (c6) {
  if (y === 2) console.log("two");
}

// An alias with a type annotation does not narrow
const z = 1;
const annotated: boolean = z === 1;
if (annotated) console.log(z === 1);

// Array's length is not readonly, so the alias does not narrow `a.length`
const a = [1];
const isEmpty = a.length === 0;
if (isEmpty) {
  if (a.length === 1) console.log("one");
}
a.push(2);
console.log(isEmpty, a.length);

// An assignment in a condition
function next(n: number): number {
  return n - 1;
}
let n = 3;
while ((n = next(n)) !== 0) console.log("n", n);
let flag = false;
if ((flag = n === 0)) console.log("flag", flag);
const both = flag && n === 0;
console.log(both, !both);
