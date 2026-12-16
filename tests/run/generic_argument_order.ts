// The arguments of a generic call are checked in the order they are evaluated, so that an assignment in one
// argument narrows a variable for the arguments after it, and only for those.
function kind<T>(o: { v: string | number; w: T | null }, x: T): string {
  return typeof o.v + " " + o.v;
}

function second<T>(o: { v: number; w: T | null }, x: T): string {
  return typeof x + " " + x;
}

function assignments(): void {
  let x: string | number = "a";
  console.log(kind({ v: x, w: null }, x = 5));
  let y: string | number = "a";
  console.log(second({ v: y = 5, w: null }, y));
}

type Tok = { text: string };

function node<T>(o: { text: string; extra: T | null }, next: T): string {
  return o.text + "/" + next;
}

function calls(): void {
  const toks: Tok[] = [{ text: "a" }, { text: "b" }];
  let i = 0;
  let cur: Tok | null = toks[0] ?? null;
  const advance = (): number => {
    i = i + 1;
    cur = toks[i] ?? null;
    return i;
  };
  if (cur !== null) {
    console.log(node({ text: cur.text, extra: null }, advance()));
  }
}

assignments();
calls();
