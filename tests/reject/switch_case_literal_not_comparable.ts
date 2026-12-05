// error: Type '"c"' is not comparable to type '"a" | "b"'.
// tsc: reject
function f(x: "a" | "b"): number {
  switch (x) {
    case "a":
      return 1;
    case "c":
      return 2;
  }
  return 0;
}
console.log(f("a"));
