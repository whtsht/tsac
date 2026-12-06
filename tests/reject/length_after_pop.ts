// error: reading 'length' narrowed to '1' is not supported here
// tsc: accept
// tsc keeps `a.length: 1` after the pop, so the switch would be exhaustive while the length is 0
function f(a: number[]): number {
  if (a.length === 1) {
    a.pop();
    switch (a.length) {
      case 1:
        return 1;
    }
  }
  return 0;
}
console.log(f([5]));
