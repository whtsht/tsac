// error: compound assignment to a property of type '"a" | "b"' is not supported
interface B {
  s: "a" | "b";
}
const b: B = { s: "a" };
b.s += "b";
console.log(b.s);
