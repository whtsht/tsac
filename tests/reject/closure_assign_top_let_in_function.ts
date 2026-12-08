// error: referencing top-level 'let' variables from functions is not supported yet
let n = 0;
function f(): void {
  const g = (): void => {
    n = 1;
  };
  g();
}
f();
console.log(n);
