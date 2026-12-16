class Holder {
  v: unknown;
  constructor(v: unknown) {
    this.v = v;
  }
}
const t: [number, string] = [1, "a"];
const h = new Holder(t);
console.log(t[1]);
const a = h.v as (number | string)[];
