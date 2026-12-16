interface Named {
  name: string;
}
interface Aged {
  age: number;
  greet(): string;
}
interface Person extends Named, Aged {
  email: string;
}
interface Box<T> {
  value: T;
}
interface Labeled<T> extends Box<T>, Named {
  label: string;
}
interface Narrow extends Named {
  name: "alice" | "bob";
}

function describe(p: Person): string {
  return p.name + " " + p.age + " " + p.email + " " + p.greet();
}
function unbox(b: Box<number>): number {
  return b.value;
}

const p: Person = { name: "a", age: 3, email: "e", greet: () => "hi" };
console.log(describe(p));
const l: Labeled<number> = { value: 7, name: "n", label: "L" };
console.log(unbox(l), l.name, l.label);
const n: Narrow = { name: "bob" };
console.log(n.name);
const ls: Labeled<string> = { value: "s", name: "m", label: "K" };
console.log(ls.value.length);
