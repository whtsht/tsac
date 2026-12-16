class B {
  v: number;
  constructor(v: number) {
    this.v = v;
  }
}
class D extends B {
  w = 1;
}
const ds: D[] = [new D(3), new D(4)];
const bs: B[] = [new B(1)];
console.log(bs.push(...ds), bs[1]?.v, bs[2]?.v);
