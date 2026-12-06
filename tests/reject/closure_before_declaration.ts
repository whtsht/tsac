// error: an arrow function cannot reference 'y' before its declaration has run (not supported)
function f(): number {
  const g = () => y;
  const y = 1;
  return g();
}
console.log(f());
