// The bodies of generic classes are checked with their type parameters standing for every type argument.
// tsac does not create instances with concrete type arguments yet, so this program only declares them.
interface CustomHash {
  customHash(): number;
}

class Vector<E> {
  declare storage: (E | undefined)[];
  declare lastIdx: number;

  constructor(size: number) {
    this.storage = new Array<E | undefined>(size);
    this.lastIdx = 0;
  }

  static with<T>(elem: T): Vector<T> | null {
    const v = new Vector<T>(1);
    v.append(elem);
    return v;
  }

  append(elem: E): void {
    this.storage[this.lastIdx] = elem;
    this.lastIdx += 1;
  }

  at(idx: number): E | undefined {
    return this.storage[idx];
  }

  forEach(fn: (e: E) => void): void {
    for (let i = 0; i < this.lastIdx; i += 1) {
      fn(this.storage[i] as E);
    }
  }

  collect<R>(fn: (e: E) => R): Vector<R> {
    const coll = new Vector<R>(this.lastIdx);
    this.forEach((e) => coll.append(fn(e)));
    return coll;
  }
}

class Set<E> {
  declare items: Vector<E>;

  constructor(size: number) {
    this.items = new Vector<E>(size);
  }

  contains(obj: E): boolean {
    let found = false;
    this.items.forEach((e) => {
      if (e === obj) found = true;
    });
    return found;
  }

  add(obj: E): void {
    if (!this.contains(obj)) this.items.append(obj);
  }
}

class IdentitySet<E> extends Set<E> {
  constructor(size: number) {
    super(size);
  }

  override contains(obj: E): boolean {
    const first = this.items.at(0);
    return first === obj;
  }
}

class Entry<K extends CustomHash, V> {
  declare key: K;
  declare value: V;
  declare next: Entry<K, V> | null;

  constructor(key: K, value: V, next: Entry<K, V> | null) {
    this.key = key;
    this.value = value;
    this.next = next;
  }

  hash(): number {
    return this.key.customHash();
  }
}

class Table<K extends CustomHash, V> {
  declare head: Entry<K, V> | null;

  constructor() {
    this.head = null;
  }

  put(key: K, value: V): void {
    this.head = new Entry<K, V>(key, value, this.head);
  }

  at(key: K): V | null {
    let e = this.head;
    while (e !== null) {
      if (e.key === key) return e.value;
      e = e.next;
    }
    return null;
  }
}

class IdentityTable<K extends CustomHash, V> extends Table<K, V> {}

console.log("declared");
