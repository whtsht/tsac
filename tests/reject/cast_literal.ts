// error: 'as' from type 'string' to type '"a" | "b"' is not supported
// tsc: accept
// The run-time check of `as` tests only that the value is a string, so k would have the type "a" | "b"
// while its value is "c", and the exhaustive switch would match no case
type K = "a" | "b";
function toK(s: string): K {
  return s as K;
}
const k = toK("c");
switch (k) {
  case "a":
    console.log(1);
    break;
  case "b":
    console.log(2);
    break;
}
