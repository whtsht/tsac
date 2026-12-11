// Arrays whose element types are a pointer type with undefined or null, which store their elements as
// nullable pointers. Holes, undefined and null stay distinct where JavaScript distinguishes them.

class Node {
  name: string;
  constructor(name: string) {
    this.name = name;
  }
}

function show(n: Node | null | undefined): string {
  if (n === undefined) return "undefined";
  if (n === null) return "null";
  return n.name;
}

const piles = new Array<Node | null | undefined>(4);
piles[1] = new Node("a");
piles[2] = null;
console.log(piles.length, show(piles[0]), show(piles[1]), show(piles[2]), show(piles[3]), show(piles[9]));

piles[6] = new Node("b");
let line = "";
for (const p of piles) line += show(p) + " ";
console.log(piles.length, line);

let calls = 0;
piles.forEach((p) => {
  calls += 1;
  line = show(p);
});
console.log("forEach calls", calls);

// Numbers that are not array indices name properties
piles[-1] = new Node("minus");
piles[0.5] = null;
console.log(piles.length, show(piles[-1]), show(piles[0.5]), show(piles[1.5]));

const copy = piles.slice(0, 7).concat([new Node("c")]);
let copyCalls = 0;
copy.forEach(() => {
  copyCalls += 1;
});
console.log(copy.length, copyCalls, show(copy[3]), show(copy[7]));

piles.length = 8;
console.log("pop", show(piles.pop()), show(piles.pop()), piles.length);
piles.length = 2;
console.log(piles.length, show(piles[1]), show(piles[6]));

piles.fill(null);
piles.push(new Node("d"));
console.log(piles.length, show(piles[0]), show(piles[1]), show(piles[2]));

const names: (string | undefined)[] = [];
names[2] = "z";
console.log(names.length, names[0], names[2], names.pop(), names.pop(), names.length);

const fns = new Array<(() => number) | undefined>(2);
fns[1] = () => 42;
const f = fns[1];
console.log(fns[0] === undefined, f === undefined ? -1 : f());

// A read of an array of objects is undefined past the end
const bodies: Node[] = [new Node("x"), new Node("y")];
let seen = "";
for (let i = 0; i < 3; i += 1) {
  const b = bodies[i];
  seen += b === undefined ? "-" : b.name;
}
console.log("seen", seen, (bodies[1] as Node).name, show(bodies.pop()));
