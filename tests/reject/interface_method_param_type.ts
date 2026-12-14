// error: Type '(x: 1) => string' is not assignable to type '(x: number) => string'.
interface Show {
  show(x: number): string;
}
const s: Show = { show: (x: 1): string => "" + x };
console.log(s.show(2));
