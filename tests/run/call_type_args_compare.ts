// A '<' before a '>=' is a comparison, not the start of type arguments.
function both(x: boolean, y: boolean): string {
  return x + " " + y;
}
const i = 1;
const n = 2;
const j = 0;
const flags = [i < n, j >= 0];
console.log(flags.length);
console.log(both(i < n, j >= 0));
console.log(both(n < i, j >= 1));
