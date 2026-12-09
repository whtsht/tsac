// error: Variable 's' is used before being assigned.
// s is not assigned when b is false
function f(b: boolean): string {
  let s: string;
  if (b) s = "yes";
  return s;
}
console.log(f(true));
