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
