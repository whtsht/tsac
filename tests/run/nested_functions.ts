function outer(n: number): number {
  function times(m: number): number {
    return m * n;
  }
  return times(3);
}
console.log("outer", outer(2));

function hoisted(limit: number): string {
  let calls = 0;
  const out = run(0);
  return out + " calls=" + calls;

  function run(i: number): string {
    calls += 1;
    if (i >= limit) return "end";
    return i + "," + run(i + 1);
  }
}
console.log("hoisted", hoisted(3));

function mutual(n: number): string {
  return isEven(n) ? "even" : "odd";
  function isEven(k: number): boolean {
    return k === 0 ? true : isOdd(k - 1);
  }
  function isOdd(k: number): boolean {
    return k === 0 ? false : isEven(k - 1);
  }
}
console.log("mutual", mutual(4), mutual(7));

function counter(): () => number {
  let count = 0;
  function bump(): number {
    count += 1;
    return count;
  }
  return bump;
}
const c = counter();
c();
console.log("value", c(), c());

function compose(steps: number[]): number {
  let index = -1;
  let total = 0;
  return dispatch(0);
  function dispatch(i: number): number {
    if (i <= index) return -1;
    index = i;
    const step = steps[i];
    if (step === undefined) return total;
    const next = (): number => dispatch(i + 1);
    total += step;
    return next();
  }
}
console.log("compose", compose([1, 2, 3]), compose([]));

class Tree {
  declare values: number[];
  constructor(values: number[]) {
    this.values = values;
  }
  sum(): number {
    const values = this.values;
    function at(i: number, acc: number = 0): number {
      const v = values[i];
      return v === undefined ? acc : at(i + 1, acc + v);
    }
    return at(0);
  }
}
console.log("method", new Tree([4, 5, 6]).sum());

const total = (xs: number[]): number => {
  let s = 0;
  for (const x of xs) {
    add(x);
    function add(v: number): void {
      s += v;
    }
  }
  return s;
};
console.log("arrow", total([1, 2, 3]));

{
  function inBlock(...xs: string[]): string {
    return xs.join("+");
  }
  console.log("block", inBlock("a", "b"));
}
