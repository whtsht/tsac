// error: Property 'g' does not exist on type 'K'.
interface H {
  h(): number;
}
function f<K extends H>(k: K): number {
  return k.g();
}
console.log("f");
