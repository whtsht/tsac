class Node {
  value: number;
  next?: Node;
  label?: string;
  constructor(value: number) {
    this.value = value;
  }
}

const a = new Node(1);
console.log(a.next === undefined, a.label === undefined);
a.next = new Node(2);
a.label = "head";
let sum = 0;
let cur: Node | undefined = a;
while (cur !== undefined) {
  sum += cur.value;
  cur = cur.next;
}
console.log(sum, a.label);
a.next = undefined;
console.log(a.next === undefined);
