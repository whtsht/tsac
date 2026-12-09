// Generic interfaces and object type aliases, also as F-bounded constraints that classes satisfy
interface Box<T> {
  value: T;
}

type Pair<A, B> = { first: A; second: B };

interface Comparable<T> {
  compareTo(other: T): number;
}

class Num {
  declare n: number;
  constructor(n: number) {
    this.n = n;
  }
  compareTo(other: Num): number {
    return this.n - other.n;
  }
}

function max<K extends Comparable<K>>(a: K, b: K): K {
  return a.compareTo(b) >= 0 ? a : b;
}

class Sorted<K extends Comparable<K>> {
  declare items: K[];
  constructor() {
    this.items = [];
  }
  // The number of items smaller than k
  rank(k: K): number {
    let n = 0;
    for (const x of this.items) {
      if (x.compareTo(k) < 0) n += 1;
    }
    return n;
  }
}

const b: Box<number> = { value: 1 };
console.log(b.value);
const p: Pair<number, string> = { first: 1, second: "a" };
console.log("pair", p.first, p.second);
console.log(max(new Num(3), new Num(5)).n);
const s = new Sorted<Num>();
s.items.push(new Num(2));
s.items.push(new Num(1));
console.log(s.rank(new Num(2)));
