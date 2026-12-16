// An alias whose body does not mention its type parameter is one type for every argument, as in tsc, so
// the instances of a generic class or interface that pass it their own parameter do not grow.
type Tag<T> = { name: string } | null;

class Box<T> {
  v: T;
  constructor(v: T) {
    this.v = v;
  }
  tag(): Box<Tag<T>> {
    return new Box<Tag<T>>({ name: "t" });
  }
}

interface I<T> {
  f: I<Tag<T>> | null;
}

const b = new Box<number>(3).tag();
console.log(b.v === null ? "" : b.v.name);
const c: Box<Tag<string>> = b.tag();
console.log(c.v === null ? "" : c.v.name);
const i: I<number> = { f: { f: null } };
console.log(i.f === null ? "none" : i.f.f === null);
