// The conditional operator: evaluation of one branch only, narrowing by the condition in each branch,
// the union of the branch types, representation changes and the contextual type of the branches.

function mark(n: number): number {
  console.log("mark", n);
  return n;
}

function sign(n: number): string {
  return n > 0 ? "positive" : n < 0 ? "negative" : "zero";
}

console.log("|", sign(3), sign(-2), sign(0), sign(-0));
console.log(mark(1) > 0 ? mark(2) : mark(3));
console.log(mark(0) > 0 ? mark(2) : mark(3));

let w: number = 1;
if (mark(w) > 5) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 41;
console.log(x !== undefined ? x + 1 : -1);
const label = w === 1 ? "one" : "other";
switch (label) {
  case "one":
    console.log("label one");
    break;
  case "other":
    console.log("label other");
    break;
}

const mixed: (number | string)[] = [];
mixed.push(w > 0 ? "text" : w);
mixed.push(w > 5 ? "text" : w);
console.log(mixed.length, mixed[0], mixed[1]);
const maybe: number | undefined = w > 5 ? 7 : undefined;
console.log("|", maybe ?? "none", (w > 0 ? x : 2) ?? 3);

const empty: number[] = w > 5 ? [1] : [];
console.log(empty.length);
type Shape = { kind: "circle"; r: number } | { kind: "square"; side: number };
const shape: Shape = w > 0 ? { kind: "circle", r: 2 } : { kind: "square", side: 3 };
if (shape.kind === "circle") console.log("circle", shape.r);

let count = 0;
const flag = w > 0 ? (count += 1) > 0 : (count += 10) > 0;
console.log(flag, count);
console.log("|", (w > 0 ? "a" : "b") + (w > 0 ? mark(4) : mark(5)), w > 0 ? true : false);
let s = "";
for (let i = 0; i < 5; i++) s += i % 2 === 0 ? "e" : "o";
console.log(s);
