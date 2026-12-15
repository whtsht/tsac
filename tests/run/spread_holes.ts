// Spread and the rest of an array pattern read the elements with the array iterator, so a hole becomes
// undefined. slice and concat keep holes.
const a: (number | undefined)[] = new Array(3);
a[1] = 5;
const b = [...a];
b.forEach((x, i) => console.log("spread", i, x));
const [h, ...r] = a;
console.log("head", h);
r.forEach((x, i) => console.log("rest", i, x));
const c = [0, ...a];
c.forEach((x, i) => console.log("mixed", i, x));

function params(...xs: (number | undefined)[]): void {
  xs.forEach((x, i) => console.log("param", i, x));
}
params(...a);
params(1, ...a);

function pattern([u, ...v]: (number | undefined)[]): void {
  console.log("u", u);
  v.forEach((x, i) => console.log("pattern", i, x));
}
pattern(a);

const flags = new Array<boolean | undefined>(2);
flags[1] = true;
[...flags].forEach((x, i) => console.log("bool", i, x));
const names = new Array<string | undefined>(2);
names[0] = "n";
[...names].forEach((x, i) => console.log("str", i, x));
const mixed = new Array<number | string | undefined>(2);
mixed[0] = "m";
[...mixed].forEach((x, i) => console.log("val", i, x));

a.slice().forEach((x, i) => console.log("slice", i, x));
a.concat(a).forEach((x, i) => console.log("concat", i, x));
