// Calls of generic functions and methods and `new` of generic classes infer their type arguments from
// the arguments. tsac does not create instances with concrete type arguments yet, so this program only
// declares them.
interface CustomHash {
  customHash(): number;
}

function hashFn<K extends CustomHash>(key: K): number {
  return key.customHash();
}

function first<T>(items: T[], fallback: T): T {
  const e = items[0];
  return e === undefined ? fallback : e;
}

function apply<A, B>(x: A, f: (a: A) => B): B {
  return f(x);
}

class Entry<K, V> {
  declare key: K;
  declare value: V;
  declare next: Entry<K, V> | null;

  constructor(key: K, value: V, next: Entry<K, V> | null) {
    this.key = key;
    this.value = value;
    this.next = next;
  }

  static of<A, B>(key: A, value: B): Entry<A, B> {
    return new Entry(key, value, null);
  }
}

class IdEntry<K, V> extends Entry<K, V> {}

class Dictionary<K extends CustomHash, V> {
  declare head: Entry<K, V> | null;

  constructor() {
    this.head = null;
  }

  atPut(key: K, value: V): number {
    this.head = this.newEntry(key, value);
    return hashFn(key);
  }

  newEntry(key: K, value: V): Entry<K, V> {
    return new Entry(key, value, this.head);
  }

  values(): V[] {
    const out: V[] = [];
    let e = this.head;
    while (e !== null) {
      out.push(e.value);
      e = e.next;
    }
    return out;
  }

  firstValue(fallback: V): V {
    return first(this.values(), fallback);
  }

  keyOf(value: V): K | null {
    const e = this.head;
    if (e === null) return null;
    return apply(e, (x: Entry<K, V>): K => x.key);
  }
}

class IdentityDictionary<K extends CustomHash, V> extends Dictionary<K, V> {
  override newEntry(key: K, value: V): Entry<K, V> {
    return new IdEntry(key, value, this.head);
  }
}

console.log("declared");
