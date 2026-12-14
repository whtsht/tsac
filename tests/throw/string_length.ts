function mark(i: number): string {
  console.log("mark", i);
  return "";
}
let s = "a";
let i = 0;
while (i < 30) {
  s = mark(i) + (s + s);
  console.log(s.length);
  i += 1;
}
