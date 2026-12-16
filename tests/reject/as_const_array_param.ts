// error: Argument of type 'readonly [1, 1]' is not assignable to parameter of type '1[]'.
const ONES = [1, 1] as const;
function clear(xs: 1[]): void {
  xs.pop();
}
clear(ONES);
