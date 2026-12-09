// error: narrowing a value of a type parameter by typeof is not supported yet
function f<T>(x: T): number {
  if (typeof x === "number") return 1;
  return 0;
}
console.log("f");
