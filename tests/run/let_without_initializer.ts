// let declarations without an initializer: a type that includes undefined gives the value undefined, and
// other variables are read only where they are definitely assigned

function pick(b: boolean): string {
  let s: string;
  if (b) {
    s = "yes";
  } else {
    s = "no";
  }
  return s;
}
console.log("pick", pick(true), pick(false));

function opt(): number {
  let n: number | undefined;
  const before = n === undefined ? -1 : 0;
  n = 4;
  return before + n;
}
console.log("opt", opt());

function loop(xs: number[]): number {
  let last: number;
  let total = 0;
  for (const x of xs) {
    last = x;
    total += last;
  }
  return total;
}
console.log("loop", loop([1, 2, 3]));

function captured(): number {
  let k: number;
  k = 3;
  const f = () => k * 2;
  k = 5;
  return f();
}
console.log("captured", captured());

function inSwitch(n: number): string {
  let r: string;
  switch (n) {
    case 1:
      r = "one";
      break;
    default:
      r = "other";
  }
  return r;
}
console.log("switch", inSwitch(1), inSwitch(2));

class Box {
  declare v: number;
  constructor(v: number) {
    this.v = v;
  }
}
function obj(b: boolean): number {
  let o: Box;
  let p: Box | null;
  if (b) o = new Box(1);
  else o = new Box(2);
  p = b ? o : null;
  return o.v + (p === null ? 0 : p.v);
}
console.log("obj", obj(true), obj(false));
let top: string;
top = "top";
console.log("top", top);
