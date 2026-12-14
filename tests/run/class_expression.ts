class Base<T> {
  items: T[] = [];
  protected first(): T | undefined {
    return this.items[0];
  }
}

const Plain = class {
  n: number = 1;
  twice(): number {
    return this.n * 2;
  }
};

export const WithFirst = class<T> extends Base<T> implements Sized {
  get size(): number {
    return this.items.length;
  }
  head(): T | undefined {
    return this.first();
  }
};

interface Sized {
  size: number;
}

const p = new Plain();
const w = new WithFirst<string>();
w.items.push("a");
w.items.push("b");
console.log(p.twice(), w.size, w.head());
