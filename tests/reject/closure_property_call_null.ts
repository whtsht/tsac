// error: Cannot invoke an object which is possibly 'null'.
interface H {
  f: ((n: number) => number) | null;
}
const h: H = { f: null };
console.log(h.f(1));
