// error: Object is possibly 'null'.
// x is assigned after h is created, so the body of h starts with the declared type of x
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
