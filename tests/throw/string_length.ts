// Creating a string longer than V8's maximum length (536870888 code units) throws a RangeError.
// mark(i) is evaluated before the concatenation on its right, so its output precedes the exception.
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
