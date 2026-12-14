// error: Variable 'x' is used before being assigned.
function f(): number {
  return 1;
}
let x: number;
try {
  x = f();
} catch {
  console.log("failed");
}
console.log(x);
