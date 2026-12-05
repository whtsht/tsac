// error: continue
// tsc: reject
function f(x: number): number {
  switch (x) {
    case 1:
      continue;
  }
  return 0;
}
console.log(f(1));
