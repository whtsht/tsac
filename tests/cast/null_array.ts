// `as` from an array type or null to the array type when the value is null
function make(on: boolean): number[] | null {
  return on ? [1, 2] : null;
}
console.log((make(true) as number[]).length);
const missing = make(false) as number[];
