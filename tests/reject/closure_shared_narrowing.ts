// error: Object is possibly 'null'.
// g can assign x, so the call discards the narrowing of x (tsc keeps it, and x.length throws)
function f(): number {
  let x: string | null = "a";
  const g = (): void => {
    x = null;
  };
  if (x !== null) {
    g();
    return x.length;
  }
  return 0;
}
console.log(f());
