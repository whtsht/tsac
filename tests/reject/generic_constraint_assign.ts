// error: Type 'K' is not assignable to type 'string'.
interface H {
  h(): number;
}
function f<K extends H>(k: K): string {
  const s: string = k;
  return s;
}
console.log("f");
