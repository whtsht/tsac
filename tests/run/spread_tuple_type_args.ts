// With type arguments, an argument in front of a tuple spread is checked against its instantiated parameter type.
function g<T>(a: T, b: number, c: string): string {
  return "" + b + c;
}

function withDefault<T, U = (number | string)[]>(u: U, a: T, c: string): string {
  return "" + a + c;
}

const t: [number, string] = [1, "x"];
console.log(g<(number | string)[]>([1], ...t));
console.log(g<{ a: number | string }>({ a: 1 }, ...t));
console.log(withDefault<number>([1], ...t));
