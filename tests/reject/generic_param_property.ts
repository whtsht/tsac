// error: Property 'length' does not exist on type 'T'.
function f<T>(x: T): number {
  return x.length;
}
console.log("f");
