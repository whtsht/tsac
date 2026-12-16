// error: 'fill' is not supported on a tuple
function f(t: [number, string]): number {
  t.fill("zz");
  return t[0] * 2;
}
console.log(f([1, "a"]));
