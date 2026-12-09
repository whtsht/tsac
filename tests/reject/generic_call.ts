// error: type arguments without type parameters are not supported yet
function id<T>(x: T): T {
  return x;
}
console.log(id(1));
