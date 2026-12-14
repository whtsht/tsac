// error: class expressions are only supported as the initializer of a top-level
function make(): number {
  const C = class {
    n: number = 1;
  };
  return new C().n;
}
console.log(make());
