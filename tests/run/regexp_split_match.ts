function show(m: (string | undefined)[] | null): string {
  if (m === null) return "null";
  let out = "[" + m.length + "]";
  for (const g of m) out += "|" + (g === undefined ? "undefined" : g);
  return out;
}
function list(m: string[]): string {
  return "[" + m.length + "]" + m.join("|");
}

console.log(
  "split string",
  list("a,b,,c".split(",")),
  list("abc".split("")),
  list("".split(",")),
  list("".split("")),
  list("abc".split("abc")),
);
console.log(
  "limit",
  list("a,b,c".split(",", 2)),
  list("a,b,c".split(",", 0)),
  list("abc".split("", 2)),
  list("a,b,c".split(",", 10)),
);
console.log(
  "split regexp",
  show("a1b22c".split(/\d+/)),
  show("abc".split(/(?:)/)),
  show("".split(/x/)),
  show("".split(/(?:)/)),
);
console.log(
  "captures",
  show("a1b2".split(/(\d)/)),
  show("ab".split(/(x)?/)),
  show("abc".split(/b/, 1)),
  show("a1b2c".split(/(\d)/, 3)),
);
console.log("separators", show("A<B>bold</B>and<CODE>coded</CODE>".split(/<(\/)?([^<>]+)>/)));
console.log(
  "edges",
  show(" a b ".split(/\s/)),
  show("abc".split(/$/)),
  show("abc".split(/^/)),
  show("ab".split(/a*?/)),
  show("ab".split(/a*/)),
);
console.log(
  "sticky",
  show("a1b2".split(/\d/y)),
  show("\u{1F600}x".split(/(?:)/u)),
  show("\u{1F600}x".split(/(?:)/)),
);

console.log(
  "match",
  show("abc".match(/b/)),
  show("abc".match(/x/)),
  show("a1b2".match(/\d/g)),
  show("a1b2".match(/x/g)),
  show("abc".match(/(?:)/g)),
);
console.log(
  "string pattern",
  show("a.c".match(".")),
  show("a+b".match("a\\+b")),
  show("abc".match("")),
  show("abc".match("(b)(x)?")),
);
const g = /a/g;
g.lastIndex = 2;
console.log("lastIndex", show("aaa".match(g)), g.lastIndex, show("baab".match(/a|(b)/g)));
console.log(
  "unicode",
  show("\u{1F600}\u{1F600}".match(/./gu)),
  show("\u{1F600}".match(/./g)),
  show("a\u{1F600}".match(/(?:)/gu)),
);
