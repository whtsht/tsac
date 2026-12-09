// error: calls of generic functions are not supported yet
function id<T>(x: T): T {
  return x;
}
console.log(id(1));
