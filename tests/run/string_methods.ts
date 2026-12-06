// String.prototype.slice, charAt, startsWith, includes, indexOf and repeat, String.fromCharCode and
// Array.prototype.join on arrays of strings, with the conversions of their positions (negative,
// fractional, NaN and infinite values) and the evaluation order of their arguments.

function nan(): number {
  return 0 / 0;
}

function mark(n: number): number {
  console.log("mark", n);
  return n;
}

const s = "hello, world";
console.log("|", s.slice(1), s.slice(-5), s.slice(2, 5), s.slice(5, 2), s.slice(), s.slice(0, -1));
console.log("|", s.slice(nan(), 3), s.slice(-100, 2), s.slice(3, 1 / 0), s.slice(2.9, 4.9));
console.log("|", s.charAt(0), s.charAt(-1) === "", s.charAt(11), s.charAt(12) === "", s.charAt(1.9));
console.log("|", s.startsWith("hell"), s.startsWith("world", 7), s.startsWith("", 99), s.startsWith("o", -3));
console.log("|", s.includes("o, w"), s.includes("z"), s.includes("", 100), s.includes("h", 1));
console.log(
  "|",
  s.indexOf("o"),
  s.indexOf("o", 5),
  s.indexOf("o", 9),
  s.indexOf("", 50),
  s.indexOf("d", -10),
);
console.log("|", s.indexOf("hello, world!"), "".indexOf(""), "aaa".indexOf("aa", 1), s.charCodeAt(1));
console.log("|", "ab".repeat(3), "ab".repeat(0) === "", "".repeat(5) === "", "x".repeat(2.9));
console.log("|", "-".repeat(nan()) === "", "y".repeat(-0.5) === "", "  ".repeat(2) + "|");
console.log(String.fromCharCode(72) + String.fromCharCode(105.7) + String.fromCharCode(65536 + 33));
console.log(String.fromCharCode(-1).charCodeAt(0), String.fromCharCode(nan()).charCodeAt(0));
console.log("|", "é😀".slice(1, 2).charCodeAt(0), "é😀".indexOf(String.fromCharCode(0xde00)));

const parts: string[] = ["a", "b", "c"];
console.log("|", parts.join(), parts.join(" | "), parts.join(""), ["x"].join("-"));
const none: string[] = [];
console.log(none.join(",") === "", [s.slice(0, 5), s.slice(7)].join(" "));
type Key = "p" | "q";
const keys: Key[] = ["p", "q"];
console.log(keys.join("+"));

let i = 0;
console.log("|", s.slice(i++, i += 3), i);
console.log("|", s.slice(mark(1), mark(4)), s.indexOf("l", mark(5)));
const words: string[] = [];
let start = 0;
while (start < s.length) {
  let end = s.indexOf(" ", start);
  if (end < 0) end = s.length;
  words.push(s.slice(start, end));
  start = end + 1;
}
console.log(words.join("/"));
