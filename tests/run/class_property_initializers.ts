const log: string[] = [];

function note(s: string): number {
  log.push(s);
  return log.length;
}

const offset = 100;

class Base {
  a: number = note("Base.a");
  b = 2;
  label = "base";
  ready = false;
  sum: number = this.a + this.b;
  constructor() {
    note("Base constructor");
  }
}

class Derived extends Base {
  c: number = note("Derived.c");
  d: number;
  // An initializer sees the scope of the class, not the parameters of the constructor.
  e: number = offset;
  constructor(offset: number) {
    note("before super");
    super();
    note("after super");
    this.d = offset + this.c;
  }
}

class NoConstructor {
  items: number[] = [];
  count: number = 0;
  add = (n: number): number => n + 1;
}

const x = new Derived(5);
console.log(log.join(", "));
console.log(x.a, x.b, x.label, x.ready, x.sum, x.c, x.d, x.e);

const n = new NoConstructor();
n.items.push(n.add(1));
n.count += 1;
console.log(n.items.length, n.count);
console.log(new NoConstructor().items.length);

class Pair<T> {
  first: T;
  second: T | undefined;
  constructor(first: T, second?: T) {
    this.first = first;
    this.second = second;
  }
}

// A derived class without a constructor passes its arguments to the base constructor and then runs
// its initializers.
class Tagged<T> extends Pair<T> {
  tag: string = "tagged";
  copy: T = this.first;
}

class Plain extends Base {
  extra: number = this.sum * 10;
}

const t1 = new Tagged(1, 2);
const t2 = new Tagged<string>("a");
console.log(t1.first, t1.second, t1.tag, t1.copy, t2.first, t2.second === undefined, t2.copy);
console.log(new Plain().extra);
