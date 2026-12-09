// Static properties are initialized in order where the class is declared, and are inherited
class Counter {
  declare n: number;
  constructor(n: number) {
    this.n = n;
  }
  static start = 10;
  static first = new Counter(Counter.start);
  static double(): number {
    return Counter.first.n * 2;
  }
  static twice = Counter.double();
  static label: string | null = null;
}

class Sub extends Counter {
  static extra = Sub.start + 1;
}

class Table<T> {
  declare items: T[];
  constructor() {
    this.items = [];
  }
  static created = 0;
}

console.log(Counter.start, Counter.first.n, Counter.twice, Sub.start, Sub.extra);
console.log(Counter.label === null, Table.created, new Table<number>().items.length);
const read = (): number => Counter.twice + 1;
console.log(read());
