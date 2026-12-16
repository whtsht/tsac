// error: A class expression in a function cannot use 'y', a name of the function
const y = "top";
function f(): string {
  const X = class {
    m(): string {
      return y;
    }
  };
  const x = new X();
  const y = "local";
  return x.m();
}
console.log(f());
