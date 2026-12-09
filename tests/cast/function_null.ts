type Compare = (a: number, b: number) => boolean;
function pick(b: boolean): Compare | null {
  if (b) return (a: number, b: number): boolean => a < b;
  return null;
}
console.log((pick(true) as Compare)(1, 2));
const f: Compare = pick(false) as Compare;
