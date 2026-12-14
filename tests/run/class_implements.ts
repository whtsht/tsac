interface Named {
  name: string;
}

interface Router<T> {
  add(path: string, value: T): void;
  match(path: string): T | undefined;
}

interface Sized {
  size: number;
}

class MapRouter<T> implements Router<T>, Named, Sized {
  name: string = "MapRouter";
  #paths: string[] = [];
  #values: T[] = [];

  add(path: string, value: T): void {
    this.#paths.push(path);
    this.#values.push(value);
  }

  match(path: string): T | undefined {
    for (let i = 0; i < this.#paths.length; i++) {
      if (this.#paths[i] === path) return this.#values[i];
    }
    return undefined;
  }

  get size(): number {
    return this.#paths.length;
  }
}

const r = new MapRouter<number>();
r.add("/a", 1);
r.add("/b", 2);
console.log("router", r.name, r.size, r.match("/b"), r.match("/c"));
