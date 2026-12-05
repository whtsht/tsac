// Block scoping and shadowing.
const a = 1;
{
  const a = 2;
  console.log(a);
  {
    let a = 3;
    a++;
    console.log(a);
  }
}
console.log(a);
for (let a = 10; a < 12; a++) {
  console.log(a);
}
function f(a: number): number {
  {
    const a = 100;
    console.log(a);
  }
  return a;
}
console.log(f(7));
