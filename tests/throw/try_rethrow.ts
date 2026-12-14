function make(n: number): number {
  const a = new Array<number | undefined>(n);
  return a.length;
}

try {
  console.log(make(2));
  console.log(make(-1));
} catch (e) {
  console.log("caught", typeof e);
  throw e;
}
console.log("not reached");
