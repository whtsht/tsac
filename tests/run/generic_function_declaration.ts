// The body of a generic function is checked with its type parameters standing for every type argument.
// tsac does not call generic functions yet, so this program only declares them.
interface CustomHash {
  customHash(): number;
}

function hashFn<K extends CustomHash>(key: K): number {
  if (!key) {
    return 0;
  }
  const hash = key.customHash();
  return hash ^ (hash >>> 16);
}

function firstOr<E>(items: (E | undefined)[], fallback: E): E {
  const e = items[0];
  if (e === undefined) {
    return fallback;
  }
  return e;
}

function same<T>(a: T, b: T | null): boolean {
  if (b !== null) {
    return a === b;
  }
  return false;
}

function unwrap<T>(x: T | undefined): T {
  return x as T;
}

function asUnknown<T>(x: T): unknown {
  return x;
}

function keep<T>(x: T): T | null {
  const y: T | null = x;
  return y;
}

console.log("declared");
