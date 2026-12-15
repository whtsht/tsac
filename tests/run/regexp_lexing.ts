// A '/' starts a regular expression where an expression may start and is a division elsewhere (ECMA-262 12).
const a = 12;
const b = 3;
const g = 2;
console.log(a / b / g, a / b / g);
function half(x: number): number {
  return x / 2;
}
console.log(half(8) / 2);
const arr = [8, 4];
console.log(arr[0]! / arr[1]!);
let n = 5;
n /= 2;
console.log(n);
console.log(/=/.test("a=b"), /=/.source);
console.log(`${a / b}`);
console.log(`${/x/.source}`);
const o = { p: 6 };
console.log(o.p / 3, 1 / /1/.source.length);
let c = 4;
console.log(c++ / 2, c-- / 2, c);
console.log(
  a /* comment / */ / 4, // /
  a / 6,
);
function find(s: string): boolean {
  return /x/.test(s);
}
console.log(find("xyz"), find("abc"));
function kind(): string {
  return typeof /x/ === "object" ? "regexp" : "other";
}
console.log(kind());
if (a > 1) /a/.test("a");
{
  const inner = 1;
  console.log(inner);
}
/b/.test("b");
console.log(a > 1 && /1/.test("12"), !/3/.test("12"), a > 1 ? /2/.test("12") : false);
const classes = /[/]\/[^/]+$/;
console.log(classes.test("//ab"), classes.test("ab"), classes.source);
console.log(/a\/b/.test("a/b"), "a/b".split("/").length, "x".replace(/x/, "/"));
const pair = [/a/, /b/];
console.log(pair.length);
const total = a / (b + /x/.source.length) / 2;
console.log(total);
