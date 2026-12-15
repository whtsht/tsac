// error: static properties of a class expression in a function are not supported yet
function make(): number {
  const C = class {
    static n: number = 1;
  };
  return new C().constructor === C ? 1 : 0;
}
console.log(make());
