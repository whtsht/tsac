// Instances of generic classes, functions and methods with type arguments without type parameters
interface Hash {
  hash(): number;
}

class Key {
  declare id: number;
  constructor(id: number) {
    this.id = id;
  }
  hash(): number {
    return this.id * 7;
  }
}

class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  get(): T {
    return this.value;
  }
  describe(): string {
    return "box";
  }
  map<R>(f: (v: T) => R): Box<R> {
    return new Box(f(this.value));
  }
  static of<A>(a: A): Box<A> {
    return new Box(a);
  }
}

class Pair<A, B> extends Box<A> {
  declare second: B;
  constructor(a: A, b: B) {
    super(a);
    this.second = b;
  }
  override describe(): string {
    return "pair";
  }
}

class Numbers extends Box<number[]> {
  override describe(): string {
    return "numbers " + this.value.length;
  }
}

class Table<K extends Hash, V> {
  declare keys: K[];
  declare values: V[];
  constructor() {
    this.keys = [];
    this.values = [];
  }
  put(k: K, v: V): number {
    this.keys.push(k);
    this.values.push(v);
    return hashOf(k);
  }
  first(): Box<V> | null {
    const v = this.values[0];
    return v === undefined ? null : new Box(v);
  }
}

function hashOf<K extends Hash>(k: K): number {
  return k.hash();
}

function firstOf<T>(xs: T[]): T | undefined {
  return xs[0];
}

const b = new Box(1);
console.log(b.get() + 1);
const s = new Box<string>("a");
console.log(s.get());
console.log(b.map((v: number): string => "n" + v).get());
console.log(Box.of(true).get());
const p = new Pair("x", 2);
const asBox: Box<string> = p;
console.log("pair", asBox.get(), asBox.describe(), p.second);
const n: Box<number[]> = new Numbers([1, 2, 3]);
console.log(n.describe());
const t = new Table<Key, string>();
console.log(t.put(new Key(3), "three"));
const f = t.first();
console.log(f === null ? "none" : f.get());
console.log(firstOf([3, 4]), firstOf(["q"]));
