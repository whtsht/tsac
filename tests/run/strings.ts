// String literals, concatenation with ToString, comparison, length and charCodeAt.

function greet(name: string): string {
  return "Hello, " + name + "!";
}

function repeat(s: string, n: number): string {
  let out = "";
  let i = 0;
  while (i < n) {
    out += s;
    i += 1;
  }
  return out;
}

function compare(a: string, b: string): void {
  console.log(a === b, a !== b, a < b, a <= b, a > b, a >= b);
}

console.log(greet("tsac"));
console.log(repeat("ab", 3));
console.log(repeat("x", 0).length, repeat("x", 0));
console.log(1, "" + 1 + 2, 1 + 2 + "", 0.1 + 0.2 + "", "n=" + -0, "b=" + true + false);
console.log("big " + 1e21 + " small " + 1e-7 + " " + 123456789012345680000);
console.log("nan " + 0 / 0 + " inf " + 1 / 0 + " " + -1 / 0);
compare("abc", "abd");
compare("abc", "abc");
compare("ab", "abc");
compare("", "a");
compare("Z", "a");
const s = "héllo \u{1F600}";
console.log(s, s.length, s.charCodeAt(0), s.charCodeAt(1), s.charCodeAt(6), s.charCodeAt(7));
console.log(s.charCodeAt(-0.5), s.charCodeAt(0 / 0), s.charCodeAt(-1), s.charCodeAt(8), s.charCodeAt(1.9));
console.log("tab\there", 'quote"s', "single's", "back\\slash", "nul\0nul".length);
console.log("lone \uD800 high", "lone \uDC00 low", "pair 😀");
let t = "a";
t += 1;
t += true;
t += "z";
console.log("t:", t, t.length);
console.log("%s");
console.log("%d %%");
console.log("no format:", "%s", 1);
console.log(1, "%d", 2);
const label = "value:";
console.log(label, 42);
