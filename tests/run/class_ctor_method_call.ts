// A constructor may call, before every property is assigned, a method on `this` that uses `this` only to
// assign properties and that no derived class overrides

class Flags {
  declare a: boolean;
  declare b: boolean;
  constructor() {
    this.a = false;
    this.b = false;
  }
  setA(v: boolean): void {
    this.a = v;
  }
  setB(v: boolean): void {
    if (v) {
      this.b = true;
    } else {
      this.b = false;
    }
  }
}

// The methods are inherited, and the calls come before name is assigned
class Task extends Flags {
  declare name: string;
  declare items: number[];
  constructor(name: string, a: boolean) {
    super();
    this.setA(a);
    this.setB(!a);
    this.items = this.makeItems(3);
    this.name = name;
  }
  // The method does not use `this`; the arrow function assigns a captured variable
  makeItems(n: number): number[] {
    const out: number[] = [];
    let total = 0;
    for (let i = 0; i < n; i++) out.push(i * 2);
    out.forEach((x) => {
      total += x;
    });
    out.push(total);
    return out;
  }
}

const t = new Task("t", true);
console.log("t", t.name, t.a, t.b, t.items.length, t.items[3]);
const u = new Task("u", false);
console.log("u", u.name, u.a, u.b);
