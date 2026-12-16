// error: A class expression in a function cannot use 'k', a name of the function
const k = 1;
function make(k: number): number {
  const C = class {
    get(): number {
      return k;
    }
  };
  return new C().get();
}
console.log(make(2), k);
