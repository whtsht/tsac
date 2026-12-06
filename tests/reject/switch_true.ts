// error: 'switch (true)' is not supported
function f(x: number): number {
  switch (true) {
    case x > 1:
      return 1;
  }
  return 0;
}
console.log(f(2));
