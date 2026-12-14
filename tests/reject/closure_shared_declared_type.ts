// error: Object is possibly 'null'.
function f(): number {
  let x: string | null = "a";
  if (x !== null) {
    const h = () => x.length;
    x = null;
    return h();
  }
  return 0;
}
console.log(f());
