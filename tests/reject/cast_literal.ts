// error: 'as' from type 'string' to type '"a" | "b"' is not supported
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
