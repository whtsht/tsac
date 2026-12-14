// `e!` gives e's value with null and undefined removed from its type.
class Node {
  declare value: number;
  declare next: Node | undefined;
  constructor(value: number, next: Node | undefined) {
    this.value = value;
    this.next = next;
  }
}

const list = new Node(1, new Node(2, new Node(3, undefined)));
console.log(list.next!.value);
console.log(list.next!.next!.value);

const counts = new Map<string, number>();
counts.set("a", 2);
const a: number = counts.get("a")!;
console.log(a + 1);

const names: (string | null)[] = ["x", null];
const first: string = names[0]!;
console.log(first.length, first!.charAt(0));

function last(xs: number[]): number {
  return xs[xs.length - 1]!;
}
console.log(last([4, 5, 6]));

let maybe: string | undefined = undefined;
maybe = "set";
console.log(maybe!);
