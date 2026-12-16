// error: Operator '*' cannot be applied to types 'string' and 'number'.
// The arguments of a generic call are checked even when its type arguments cannot be inferred.
function f<T>(o: { v: T }): number {
  return 1;
}
console.log(f({ v: 1 + "s" * 2 }));
