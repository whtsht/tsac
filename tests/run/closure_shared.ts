// Arrow functions that capture variables assigned after their declaration: the function that declares
// a variable and the function values read and write the same variable, and each run of a declaration
// creates a new variable

function sum(xs: number[]): number {
  let total = 0;
  xs.forEach((x) => {
    total += x;
  });
  return total;
}
console.log("sum", sum([1, 2, 3]));

// Each call creates a new n
function counter(): () => number {
  let n = 0;
  return () => {
    n++;
    return n;
  };
}
const c1 = counter();
const c2 = counter();
console.log("counter", c1(), c1(), c2(), c1());

// The function value reads the value assigned after it was created
function late(): number {
  let n = 1;
  const g = () => n;
  n = 2;
  return g();
}
console.log("late", late());

function param(n: number): () => number {
  const inc = (): void => {
    n = n + 10;
  };
  inc();
  n += 1;
  return () => n;
}
console.log("param", param(1)());

// Each iteration runs the declaration of y again
function perIteration(): string {
  const fs: (() => number)[] = [];
  for (const x of [1, 2, 3]) {
    let y = x;
    fs.push(() => y);
    y = y * 10;
  }
  let i = 0;
  while (i < 2) {
    let z = i;
    fs.push(() => z);
    z += 100;
    i++;
  }
  let out = "";
  for (const f of fs) out += " " + f();
  return out;
}
console.log("perIteration" + perIteration());

// A for-of `let` variable is also created for each iteration
function forOfLet(): number {
  const fs: (() => number)[] = [];
  for (let x of [1, 2]) {
    fs.push(() => x);
    x = -x;
  }
  let s = 0;
  for (const f of fs) s = s * 10 + f();
  return s;
}
console.log("forOfLet", forOfLet());

// inner reaches s through outer
function nested(): string {
  let s = "a";
  const outer = (): void => {
    const inner = (): void => {
      s = s + "b";
    };
    inner();
    inner();
    s = s + "c";
  };
  outer();
  return s;
}
console.log("nested", nested());

// A parameter of an arrow function that a nested arrow function assigns
function arrowParam(): number {
  const f = (k: number): number => {
    const g = (): void => {
      k *= 3;
    };
    g();
    return k;
  };
  return f(5);
}
console.log("arrowParam", arrowParam());

function union(): string {
  let v: string | number = 1;
  const set = (x: string): void => {
    v = x;
  };
  const before = typeof v;
  set("z");
  return before + " " + typeof v + " " + v;
}
console.log("union", union());

interface Point {
  x: number;
  y: number;
}

// The cells of arrays and objects keep their values alive across collections
function pointers(): string {
  let p: Point = { x: 1, y: 2 };
  let xs: string[] = [];
  const update = (i: number): void => {
    p = { x: p.x + i, y: p.y };
    xs.push("" + i);
  };
  for (let i = 0; i < 20000; i++) {
    const garbage = [i, i + 1, i + 2];
    if (garbage.length !== 3) return "lost";
    if (i % 5000 === 0) update(i);
  }
  return p.x + " " + p.y + " " + xs.join(",");
}
console.log("pointers", pointers());

class Acc {
  declare total: number;
  constructor() {
    this.total = 0;
  }
  addAll(xs: number[], scale: number): number {
    xs.forEach((x) => {
      scale += 1;
      this.total += x * scale;
    });
    return scale;
  }
}
const acc = new Acc();
console.log("method", acc.addAll([1, 2], 10), acc.total);

function inSwitch(k: number): number {
  switch (k) {
    case 1: {
      let m = 1;
      const f = (): void => {
        m = 7;
      };
      f();
      return m;
    }
    default:
      return 0;
  }
}
console.log("switch", inSwitch(1));

// A top-level variable that an arrow function in the top-level code assigns
let top = 0;
const bump = (): void => {
  top += 5;
};
bump();
bump();
console.log("top", top);
let label: string | undefined = undefined;
const setLabel = (s: string): void => {
  label = s;
};
setLabel("set");
console.log("label", label);
