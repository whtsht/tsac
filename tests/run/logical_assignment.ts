// `t ??= v`, `t ||= v` and `t &&= v` assign v only when t is nullish, falsy or truthy, and give the
// resulting value of t.
class Box {
  declare value: string | undefined;
  declare items: number[] | undefined;
  declare count: number;
  constructor() {
    this.value = undefined;
    this.items = undefined;
    this.count = 0;
  }
  // The property is narrowed after the assignment.
  get_(): string {
    this.value ??= "made";
    return this.value;
  }
  list(): number[] {
    return (this.items ??= []);
  }
}

const stats = { calls: 0, picks: 0, at: 0 };

function fresh(s: string): string {
  stats.calls += 1;
  return s;
}

let a: number | undefined = undefined;
a ??= 1;
a ??= 2;
console.log(a);

let b = 0;
b ||= 5;
b ||= 6;
console.log(b);

let c = 1;
c &&= 7;
console.log(c);
let d = 0;
d &&= 8;
console.log(d);

let s: string | null = null;
console.log("s", s ??= fresh("x"), s ??= fresh("y"), stats.calls);

const box = new Box();
console.log("box", box.get_(), box.get_());
box.list().push(3);
box.list().push(4);
console.log(box.list().length);

// The right side runs only when the assignment happens.
let flag = true;
flag ||= fresh("no") === "no";
console.log(flag, stats.calls);

// The object and the index of the target are evaluated once.
const boxes = [new Box(), new Box()];
function pick(i: number): Box {
  stats.picks += 1;
  return boxes[i] ?? new Box();
}
pick(1).value ??= "one";
pick(1).value ??= "two";
console.log("pick", boxes[1]?.value, stats.picks);

const rows: (number[] | undefined)[] = [undefined, [1]];
function next(): number {
  stats.at += 1;
  return stats.at - 1;
}
rows[next()] ??= [9, 9];
rows[next()] ??= [8];
console.log(rows[0]?.length, rows[1]?.length, stats.at);

const counts = new Map<string, number>();
function bump(key: string): number {
  let n = counts.get(key);
  n ??= 0;
  counts.set(key, n + 1);
  return n + 1;
}
bump("k");
console.log(bump("k"));
