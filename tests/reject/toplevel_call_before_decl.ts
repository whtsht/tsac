// error: 'f' can read 'x' before its declaration has run
// tsc: accept
// Deno throws a ReferenceError (TDZ); tsc does not detect it
function f(): number {
  return x;
}
console.log(f());
const x = 1;
