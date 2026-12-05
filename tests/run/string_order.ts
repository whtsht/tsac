// Left-to-right evaluation of string operands, string compound assignment and string arguments.
function show(s: string): string {
  console.log(s);
  return s;
}
function join(a: string, b: string): string {
  return a + "|" + b;
}
console.log(show("a") + show("b"));
console.log(show("c") + 1 + show("d"));
console.log(show("e") === show("f"), show("g") < show("h"));
console.log(join(show("i"), show("j")));
console.log(show("k").length + show("l").charCodeAt(0));
let s = "x";
console.log(s + (s = "y") + s);
let t = "p";
t += t = "q";
console.log(t);
let u = "m";
u += show("n") + u;
console.log(u);
let u2 = "a";
console.log((u2 += "b") + u2);
let r2 = "x";
console.log((r2 = "y") < r2, r2 === (r2 = "z"));
