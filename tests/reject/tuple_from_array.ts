// error: Type '(number | string)[]' is not assignable to type '[string, number]'.
const a: (string | number)[] = ["a", 1];
const t: [string, number] = a;
console.log(t.length);
