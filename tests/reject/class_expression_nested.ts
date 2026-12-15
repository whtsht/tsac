// error: A class expression in a function cannot use 'k', a name of the function
function make(k: number): number {
  const C = class {
    n: number = k;
  };
  return new C().n;
}
console.log(make(1));
