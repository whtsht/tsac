function show(a: number[]): string {
  let s = "[";
  for (const x of a) s += (s === "[" ? "" : ",") + x;
  return s + "]";
}

const a = [1, 2];
console.log(a.push(...[3, 4, 5]), show(a));
const none: number[] = [];
console.log(a.push(...none), show(a));
console.log(a.push(...a), show(a));

const big: number[] = [];
for (let i = 0; i < 100; i++) big.push(i);
const sink: number[] = [];
sink.push(...big);
sink.push(...big);
console.log(sink.length, sink[199]);

const words = ["x"];
words.push(...["y", "z"]);
console.log(words.join(","));

const flags = [true];
flags.push(...[false, true]);
console.log(flags.length, flags[1]);

const holey: (number | undefined)[] = [1];
const src: (number | undefined)[] = [];
src[2] = 7;
holey.push(...src);
console.log(holey.length, holey[1], holey[3]);
console.log(src.length);

class P {
  n: number;
  constructor(n: number) {
    this.n = n;
  }
}
const ps: P[] = [new P(1)];
ps.push(...[new P(2), new P(3)]);
console.log(ps.length, ps[2]?.n);

const nested: number[][] = [[1]];
nested.push(...[[2], [3, 4]]);
console.log(nested.length, show(nested[2] ?? []));
