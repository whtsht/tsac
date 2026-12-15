function maybe(x: string | undefined): string | undefined {
  return x;
}
const s = "abc";
console.log("s", s[0], s[1], s[2], s[3], s[-1], s[1.5], s[0 / 0], s[1 / 0], s[-0]);
let i = 2;
console.log("i", s[i], s[i + 1], s[i] === "c", s[i + 1] === undefined);
console.log("".length, ""[0]);
// Indexes are UTF-16 code units: a non-BMP character is two elements.
const u = "é😀z";
console.log(u.length, u[0] === "é", u[1] === "\ud83d", u[2] === "\ude00", u[3], u[4]);
const m = maybe("xy");
const none = maybe(undefined);
console.log("m", m?.[0], m?.[1], m?.[2], none?.[0]);
function slash(p: string): boolean {
  return p[0] === "/";
}
console.log(slash("/a"), slash("a"), slash(""));
