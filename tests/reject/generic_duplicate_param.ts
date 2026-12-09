// error: Duplicate identifier 'T'.
function f<T, T>(x: T): T {
  return x;
}
console.log("f");
