const a: (number | string)[] = [1, "a"];
const b = [...a, true];
console.log(b.length);
const c = b as unknown as (number | string)[];
