// error: cannot reference 'k' before its declaration has run
function f(): number {
  const r = g();
  const k = 1;
  return r;
  function g(): number {
    return k;
  }
}
console.log(f());
