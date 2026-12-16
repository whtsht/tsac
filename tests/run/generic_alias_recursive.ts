type List<T> = { value: T; next: List<T> } | null;

function sum(l: List<number>): number {
  let s = 0;
  let c = l;
  while (c !== null) {
    s += c.value;
    c = c.next;
  }
  return s;
}
function join(l: List<string>): string {
  return l === null ? "" : l.value + join(l.next);
}

const l: List<number> = { value: 1, next: { value: 2, next: null } };
console.log(sum(l), sum(null));
const ls: List<string> = { value: "a", next: { value: "b", next: null } };
console.log(join(ls));
