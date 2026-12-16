function id<T>(x: T): T {
  return x;
}
function pair<T, U = (number | string)[]>(x: T, y: U): U {
  return y;
}
class Holder {
  declare tag: string;
  constructor(tag: string) {
    this.tag = tag;
  }
  pick<T>(x: T): T {
    return x;
  }
}

const xs = id<(number | string)[]>([1, 2]);
xs.push("three");
console.log(xs.length, xs[2]);
const o = id<{ x: number | string }>({ x: 1 });
o.x = "q";
console.log(o.x);
const m = id<Map<string, number>>(new Map());
m.set("k", 1);
console.log(m.size);
const ys = pair<number>(0, [4]);
ys.push("five");
console.log(ys.length, ys[0], ys[1]);
const zs = new Holder("h").pick<(number | string)[]>([6]);
zs.push("seven");
console.log(zs.length, zs[0], zs[1]);
