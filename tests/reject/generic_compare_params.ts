// error: This comparison appears to be unintentional because the types 'T' and 'U' have no overlap.
function f<T, U>(a: T, b: U): boolean {
  return a === b;
}
console.log("f");
