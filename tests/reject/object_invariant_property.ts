// error: tsac requires corresponding properties to have identical types
// tsc: accept
// Through m, undefined could be written to o.k, whose type is number
const o = { k: 1 };
const m: { k: number | undefined } = o;
m.k = undefined;
console.log(o.k);
