// error: an arrow function cannot reference 'fact' before its declaration has run (not supported)
function f(): number {
  const fact = (n: number): number => n <= 1 ? 1 : n * fact(n - 1);
  return fact(5);
}
console.log(f());
