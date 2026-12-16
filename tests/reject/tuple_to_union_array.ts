// error: zelk requires every element type of a tuple to be identical to the element type of the array
const u: [number, string] = [1, "a"];
const b: (number | string)[] = u;
b.fill("zz");
const m: number = u[0];
console.log(m * 2);
