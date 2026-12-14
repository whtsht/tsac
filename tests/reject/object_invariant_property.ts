// error: tsac requires corresponding properties to have identical types
const o = { k: 1 };
const m: { k: number | undefined } = o;
m.k = undefined;
console.log(o.k);
