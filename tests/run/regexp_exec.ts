function show(m: (string | undefined)[] | null): string {
  if (m === null) return "null";
  let out = "";
  for (let i = 0; i < m.length; i++) {
    const g = m[i];
    out += (i > 0 ? "|" : "") + (g === undefined ? "undefined" : g);
  }
  return out;
}

const word = /(\w+)@(\w+)?/;
console.log(
  "groups",
  show(word.exec("mail ann@ex now")),
  show(word.exec("mail bob@ now")),
  show(word.exec("...")),
);
console.log(
  "alternatives",
  show(/(a)|(b)/.exec("b")),
  show(/x*/.exec("abc")),
  show(/(?:ab)+(c)?/.exec("xababy")),
);

const all = /a(\d)/g;
console.log("global", all.lastIndex, show(all.exec("a1 a2 a3")), all.lastIndex);
console.log("global", show(all.exec("a1 a2 a3")), all.lastIndex, show(all.exec("a1 a2 a3")), all.lastIndex);
console.log("global", show(all.exec("a1 a2 a3")), all.lastIndex, show(all.exec("a1 a2 a3")), all.lastIndex);

const sticky = /b/y;
console.log("sticky", sticky.test("abc"), sticky.lastIndex);
sticky.lastIndex = 1;
console.log("sticky", sticky.test("abc"), sticky.lastIndex, sticky.test("abc"), sticky.lastIndex);

const plain = /b/;
plain.lastIndex = 5;
console.log("plain", plain.test("abc"), plain.lastIndex);

const g2 = /b/g;
g2.lastIndex = 9;
console.log("beyond", g2.test("abc"), g2.lastIndex);
g2.lastIndex = -3;
console.log("negative", g2.test("abc"), g2.lastIndex);
g2.lastIndex = 1.9;
console.log("fraction", g2.test("abc"), g2.lastIndex);

console.log(
  "flags",
  /HELLO/i.test("say hello"),
  /^b/m.test("a\nb"),
  /^b/.test("a\nb"),
  /a.c/.test("a\nc"),
  /a.c/s.test("a\nc"),
);
console.log(
  "unicode",
  /\u{1F600}/u.test("\u{1F600}"),
  /^.$/u.test("\u{1F600}"),
  /^.$/.test("\u{1F600}"),
  /^..$/.test("\u{1F600}"),
);
console.log(
  "syntax",
  /\bfoo\b/.test("a foo b"),
  /(?<=\$)\d+/.exec("cost $42")?.[0],
  /a(?!b)/.test("ab"),
  /(a)\1/.test("aa"),
);
console.log("named", show(/(?<year>\d{4})-(?<month>\d\d)/.exec("on 2024-05-17")));
console.log("property", /[\p{L}]+/u.exec("héllo wörld")?.[0], /\d+/.exec("x")?.length);
console.log("backtrack", show(/(a+)+b/.exec("aaaaaaaaaaaaaaaaaaaab")), show(/é/i.exec("É")));
