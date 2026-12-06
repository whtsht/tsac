// error: 'this' is only supported in the methods and the constructor of a class
function f(): number {
  return this;
}
console.log(f());
