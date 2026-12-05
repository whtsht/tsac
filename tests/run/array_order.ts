// Evaluation order of array literals, push and for-of.
function show(n: number): number {
  console.log("show", n);
  return n;
}
function pair(x: number, y: number): number {
  return x * 1000 + y;
}
function pick(a: number[], tag: string): number[] {
  console.log("pick", tag);
  return a;
}
const a = [show(1), show(2), show(3)];
console.log(a.length);
// The receiver is evaluated before the argument
pick(a, "receiver").push(show(4));
// Operands that observe the array are evaluated in order
console.log(a.push(5) + a.length);
console.log(a.length + a.push(6));
console.log(pair(a.length, a.push(6)), pair(a.push(6), a.length));
const n = [a.length, a.push(7), a.length];
console.log(n.length);
for (const x of n) console.log(x);
// The iterated expression is evaluated once
for (const x of pick([show(8), show(9)], "loop")) console.log("item", x);
