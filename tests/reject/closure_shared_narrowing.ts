// error: Object is possibly 'null'.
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
