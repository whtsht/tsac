// error: reading a property narrowed to '"a"' is not supported here
// tsc: accept
// tsc keeps `b.k: "a"` after setB, so it would consider the switch exhaustive while b.k is "b"
interface Box {
  k: "a" | "b";
}
function setB(b: Box): void {
  b.k = "b";
}
function f(b: Box): number {
  if (b.k === "a") {
    setB(b);
    switch (b.k) {
      case "a":
        return 1;
    }
  }
  return 0;
}
console.log(f({ k: "a" }));
