// error: Object is possibly 'null'.
// From the second iteration on, g is the function created at the end of the previous one
function f(): number {
  let x: string | null = "a";
  let g: () => void = () => {};
  let n = 0;
  for (let i = 0; i < 2; i++) {
    if (x !== null) {
      g();
      n += x.length;
    }
    g = () => {
      x = null;
    };
  }
  return n;
}
console.log(f());
