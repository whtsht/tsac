// error: generic nested function declarations are not supported
function f(): number {
  function id<T>(x: T): T {
    return x;
  }
  return id(1);
}
console.log(f());
