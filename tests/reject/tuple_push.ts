// error: 'push' is not supported on a tuple
function h(t: [number, string]): number {
  t.pop();
  t.pop();
  t.push("s");
  t.push(3);
  return t[0] * 2;
}
console.log(h([1, "a"]));
