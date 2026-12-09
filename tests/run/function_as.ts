// `as` removes the members other than the function type from a union that has that function type
type Compare = (a: number, b: number) => boolean;

function pick(b: boolean): Compare | null {
  if (b) return (a: number, b: number): boolean => a < b;
  return null;
}

const f = pick(true) as Compare;
console.log(f(1, 2));
console.log((pick(true) as (a: number, b: number) => boolean)(3, 2));
const g: Compare | undefined = (a: number, b: number): boolean => a === b;
console.log((g as Compare)(4, 4));
