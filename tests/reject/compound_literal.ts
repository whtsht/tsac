// error: compound assignment to a property of type '"a" | "b"' is not supported
// tsc: accept
// tsc accepts compound assignments to literal types: b.s would have the type "a" | "b" while its value
// is "ab"
interface B {
  s: "a" | "b";
}
const b: B = { s: "a" };
b.s += "b";
console.log(b.s);
