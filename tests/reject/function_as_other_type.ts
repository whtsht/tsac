// error: 'as' to a function type is only supported from a type that has that function type (the run-time check of 'as' cannot test the parameter types and the return type of a function)
type F = (a: string) => void;
type G = (a: number) => void;
function pick(b: boolean): F | null {
  if (b) return (a: string): void => console.log(a);
  return null;
}
const g = pick(true) as G | null;
console.log(g);
