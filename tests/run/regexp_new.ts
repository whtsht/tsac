const r = new RegExp("a+(b)?", "gi");
console.log(
  "props",
  r.source,
  r.flags,
  r.global,
  r.ignoreCase,
  r.multiline,
  r.sticky,
  r.unicode,
  r.dotAll,
  r.hasIndices,
  r.lastIndex,
);
console.log("string", r.toString(), "" + r, r.test("xAAb"), r.lastIndex);
console.log(
  "source",
  new RegExp("x").flags === "",
  new RegExp("").source,
  new RegExp("a/b").source,
  new RegExp("[/]").source,
  new RegExp("a\nb").source,
);
console.log("flags", new RegExp("a", "yusimgd").flags, /b/dgimsuy.flags, /\//.source);
console.log(
  "escapes",
  new RegExp("\\d+").test("a1"),
  new RegExp("\\\\").source,
  new RegExp("^" + "a.c" + "$").test("abc"),
);
console.log("toString", /a/.toString(), /a/gi.toString(), new RegExp("a", "v").flags);

function attempt(pattern: string, flags: string): string {
  try {
    return new RegExp(pattern, flags).flags;
  } catch {
    return "SyntaxError";
  }
}
console.log(
  "invalid",
  attempt("(", ""),
  attempt("a", "gg"),
  attempt("a", "x"),
  attempt("a", "uv"),
  attempt("[b-a]", ""),
  attempt("a{2,1}", ""),
);
console.log(
  "invalid",
  attempt("\\", ""),
  attempt("(?<n>a)(?<n>b)", ""),
  attempt("\\p{Nope}", "u"),
  attempt("{", "u"),
  attempt("{", ""),
  attempt("a**", ""),
);

const a = new RegExp("a", "g");
const b = new RegExp("a", "g");
a.test("a");
console.log("separate", a.lastIndex, b.lastIndex, a === b);
function make(): RegExp {
  return /a/g;
}
const m1 = make();
m1.lastIndex = 3;
console.log("fresh", make().lastIndex, m1.lastIndex, make() === make());
const list: RegExp[] = [/a/, new RegExp("b")];
let hits = 0;
for (const re of list) if (re.test("ab")) hits += 1;
console.log("array", hits);
function describe(pattern: RegExp | string): string {
  return typeof pattern === "string" ? pattern : pattern.source;
}
console.log("union", describe("x"), describe(/y/));
