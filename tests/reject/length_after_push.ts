// error: reading 'length' narrowed to '0' is not supported here
// tsc: accept
// tsc keeps `a.length: 0` after the push, so the switch would be exhaustive while the length is 1
function f(a: number[]): number {
  if (a.length === 0) {
    a.push(1);
    switch (a.length) {
      case 0:
        return 0;
    }
  }
  return 1;
}
console.log(f([]));
