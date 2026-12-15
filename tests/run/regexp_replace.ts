console.log("global", "a-b-c".replace(/-/g, "+"), "a-b-c".replace(/-/, "+"), "none".replace(/x/g, "y"));
console.log("string", "aXbX".replace("X", "[$&]"), "abc".replace("", "_"), "a.b".replace(".", "$$"));
console.log("patterns", "abc".replace(/(b)/, "[$1$1]"), "abc".replace(/b/, "$`|$'"));
console.log(
  "digits",
  "abc".replace(/(a)(b)(c)/, "$3$2$1 $4 $01 $10 $0 $"),
  "abcdefghijk".replace(/(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)/, "$11-$10-$9"),
);
console.log("unmatched", "ab".replace(/(x)?b/, "[$1]"), "ab".replace(/(a)|(b)/g, "[$1|$2]"));
console.log("empty", "abc".replace(/x*/g, "-"), "abc".replace(/(?:)/g, "."), "".replace(/^/g, "!"));
console.log(
  "function",
  "x1y22".replace(/\d+/g, (m, o) => "<" + m + "@" + o + ">"),
  "abc".replace("b", (m) => m + m),
);
console.log("order", "aaa".replace(/a/g, (m, o) => "" + o), "a b".replace(/\s/, () => "$&"));

const sticky = /a/y;
console.log(
  "sticky",
  "aab".replace(sticky, "x"),
  sticky.lastIndex,
  "aab".replace(sticky, "x"),
  sticky.lastIndex,
  "baa".replace(sticky, "x"),
);
const g = /a/g;
g.lastIndex = 2;
console.log("lastIndex", "aaa".replace(g, "x"), g.lastIndex);
const once = /a/;
once.lastIndex = 2;
console.log("ignored", "aaa".replace(once, "x"), once.lastIndex);
console.log("unicode", "\u{1F600}x".replace(/(?:)/gu, "-"), "\u{1F600}x".replace(/(?:)/g, "-").length);
console.log("chain", " a  b ".replace(/^\s+/, "").replace(/\s+$/, "").replace(/\s+/g, " "));
