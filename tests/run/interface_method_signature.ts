// A method signature declares a property of a function type
interface CustomHash {
  customHash(): number;
}

interface Formatter {
  format(value: number, digits: number): string;
  name: string;
}

function hashOf(h: CustomHash): number {
  return h.customHash();
}

const h: CustomHash = { customHash: (): number => 42 };
const f: Formatter = { format: (value, digits) => "" + value + ":" + digits, name: "fixed" };
const detached = f.format;
console.log(hashOf(h), f.format(3.5, 2), detached(2.5, 0), f.name);

// A method signature and a property of the same function type are the same type
const g: { format: (value: number, digits: number) => string; name: string } = f;
console.log(g.format(1, 1));
