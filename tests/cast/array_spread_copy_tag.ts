const a: (number | string)[] = [1, "a"];
const b: (number | string | boolean)[] = [...a];
b.push(true);
console.log(b.length);
const c = b as unknown as (number | string)[];
