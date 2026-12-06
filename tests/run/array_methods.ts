// Array.prototype.includes, pop, concat, slice and fill

function show(a: number[]): string {
  let s = "[";
  for (const x of a) s += (s === "[" ? "" : ",") + x;
  return s + "]";
}

function showStr(a: string[]): string {
  return "[" + a.join(",") + "]";
}

const nan = 0 / 0;
const inf = 1 / 0;

// includes compares with SameValueZero: NaN is found, and +0 and -0 are equal
const nums = [1, 2, nan, -0];
console.log(nums.includes(2), nums.includes(3), nums.includes(nan), nums.includes(0), nums.includes(-0));
const empty: number[] = [];
console.log(empty.includes(0), [0].includes(-0), [1].includes(nan));
const words = ["ab", "", "c"];
console.log(words.includes("ab"), words.includes(""), words.includes("a"), words.includes("abc"));
type Kind = "x" | "y";
const kinds: Kind[] = ["x"];
const k: Kind = "x";
console.log(kinds.includes(k), kinds.includes("y"));
// The search string is compared by contents, not by identity
console.log(words.includes("a" + "b"));

// pop returns the removed element, or undefined for an empty array
const stack = [1, 2, 3];
console.log(stack.pop(), stack.length, stack.pop(), stack.pop(), stack.pop(), stack.length);
const flags = [true, false];
console.log(flags.pop(), flags.pop(), flags.pop());
const names = ["a", "b"];
const last = names.pop();
console.log("pop:", last, showStr(names), typeof last);
interface Point {
  x: number;
}
const points: Point[] = [{ x: 1 }];
const p = points.pop();
console.log(p === undefined ? -1 : p.x, points.pop() === undefined, points.length);
const mixed: (number | string)[] = [1, "two"];
console.log("-", mixed.pop(), mixed.pop(), mixed.pop());
const holes: (number | undefined)[] = [undefined, 5];
console.log(holes.pop(), holes.pop(), holes.length);
const nested = [[1], [2, 3]];
const inner = nested.pop();
console.log("-", inner === undefined ? "none" : show(inner), nested.length);
// A push after a pop stores the new element where the removed one was
const reuse = [1, 2];
const removed = reuse.pop();
reuse.push(7);
console.log(removed, show(reuse));

// concat returns a new array; the receiver and the argument are not changed
const left = [1, 2];
const right = [3];
const both = left.concat(right);
both.push(4);
console.log("-", show(both), show(left), show(right));
console.log("-", show(left.concat([])), show(empty.concat(left)), empty.concat(empty).length);
console.log(show(left.concat(left)));
console.log(["a"].concat(["b", "c"]).join("-"));
const objs = points.concat([{ x: 8 }, { x: 9 }]);
console.log(objs.length, objs[1] === undefined ? 0 : objs[1].x);
const flagsBoth = [true].concat([false, true]);
console.log(flagsBoth.length, flagsBoth[2]);

// slice counts negative positions from the end and clamps positions to the length
const xs = [10, 20, 30, 40, 50];
console.log(
  "-",
  show(xs.slice()),
  show(xs.slice(1)),
  show(xs.slice(1, 3)),
  show(xs.slice(-2)),
  show(xs.slice(-2, -1)),
);
console.log("-", show(xs.slice(3, 1)), show(xs.slice(9)), show(xs.slice(-9, 2)), show(xs.slice(nan, 2)));
console.log(
  "-",
  show(xs.slice(1, inf)),
  show(xs.slice(1.7, 3.2)),
  show(xs.slice(-inf, -inf)),
  show(xs.slice(0, -0)),
);
const copy = xs.slice();
copy.push(60);
console.log(copy.length, xs.length);
console.log("-", showStr(words.slice(0, 1)), words.slice(1).length);

// Arguments are evaluated after the receiver, from left to right
const trace = { log: "" };
function arr(tag: string, a: number[]): number[] {
  trace.log += tag;
  return a;
}
function num(tag: string, n: number): number {
  trace.log += tag;
  return n;
}
console.log(
  "-",
  show(arr("r", xs).slice(num("s", 1), num("e", 2))),
  show(arr("a", [1]).concat(arr("b", [2]))),
);
console.log(arr("i", xs).includes(num("v", 20)), trace.log);
// The argument of concat is evaluated before the receiver's elements are copied
const grow = [1];
console.log("-", show(grow.concat(grow.slice(0, grow.push(2)))), show(grow));

// fill stores the value in each representation of the elements, counting negative positions from the end
const bools = [false, false, false, false];
bools.fill(true, 1, -1);
console.log(bools[0], bools[1], bools[2], bools[3]);
const letters = ["a", "b", "c"];
letters.fill("z", -2);
let joined = "";
for (const l of letters) joined += l;
console.log(joined);
const rows = [[1], [2], [3]];
const row = [0];
rows.fill(row, 0, 2);
console.log(rows[0] === row, rows[1] === row, rows[2] === row);
