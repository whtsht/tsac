// error: Function lacks ending return statement and return type does not include 'undefined'.
// tsc: reject
type Op = "add" | "sub" | "mul";
function f(op: Op): number {
  switch (op) {
    case "add":
      return 1;
    case "sub":
      return 2;
  }
}
console.log(f("add"));
