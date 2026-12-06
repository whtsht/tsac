// error: continue is only allowed inside a loop
function f(x: number): number {
  switch (x) {
    case 1:
      continue;
  }
  return 0;
}
console.log(f(1));
