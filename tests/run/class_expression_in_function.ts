class Base<T> {
  items: T[] = [];
  protected first(): T | undefined {
    return this.items[0];
  }
}

const step = 10;

function bump(n: number): number {
  return n + step;
}

function count(xs: string[]): number {
  const Exposed = class<T> extends Base<T> {
    all(): T[] {
      return this.items;
    }
    head(): T | undefined {
      return this.first();
    }
  };
  const e = new Exposed<string>();
  for (const x of xs) e.items.push(x);
  return e.all().length + (e.head() === undefined ? 0 : 100);
}

const other = (n: number): number => {
  const Exposed = class {
    v: number = 2;
    get(): number {
      return bump(this.v);
    }
    static make(): number {
      return step;
    }
  };
  return new Exposed().get() + n;
};

class Shape {
  base(): number {
    return 1;
  }
}

class Outer extends Shape {
  run(): number {
    const Inner = class extends Shape {
      override base(): number {
        return 5;
      }
    };
    return new Inner().base() + this.base();
  }
}

class Derived extends Outer {
  tag(): number {
    const Local = class {
      n: number = 7;
    };
    return new Local().n;
  }
  constructor() {
    super();
  }
}

console.log(count(["a", "b"]), other(1), count([]), new Outer().run(), new Derived().tag());
