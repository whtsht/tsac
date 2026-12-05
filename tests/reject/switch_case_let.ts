// error: declarations directly in a case clause are not supported
// tsc: accept
// A declaration in a case clause is in scope in the other clauses, where it may be uninitialized
function f(x: number): number {
  switch (x) {
    case 1:
      const y = 2;
      return y;
  }
  return 0;
}
console.log(f(1));
