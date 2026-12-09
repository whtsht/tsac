// error: Type '(x: 1) => string' is not assignable to type '(x: number) => string'.
// tsc compares the parameters of a method signature bivariantly and accepts the assignment; tsac
// requires identical function types, as for other function types
interface Show {
  show(x: number): string;
}
const s: Show = { show: (x: 1): string => "" + x };
console.log(s.show(2));
