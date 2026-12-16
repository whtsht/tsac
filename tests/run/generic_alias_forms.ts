interface Route {
  path: string;
}
interface Idx {
  id: number;
}
interface Params {
  id: number;
}
type Pair<T> = [T, number];
type Maybe<T> = T | undefined;
type Fn<A, R = A> = (a: A) => R;
type Result<T> = [[T, Idx][], string[]] | [[T, Params][]];
type HandlerData<T> = [T, Idx][];
type Matcher<T> = [RegExp, HandlerData<T>[], Result<T>[]];
type Opt<T> = { value: T } | null;
type Wrapped<T> = Pair<Maybe<T>>;

function first<T>(p: Pair<T>): T {
  return p[0];
}
function orElse(m: Maybe<number>, d: number): number {
  return m === undefined ? d : m;
}
function total(r: Result<Route>): number {
  const hit = r[0][0];
  if (hit === undefined) return 0;
  const stash = r[1];
  return stash ? stash.length + hit[1].id : hit[1].id;
}
function unwrap(o: Opt<string>): string {
  return o === null ? "none" : o.value;
}

const p: Pair<string> = ["a", 1];
console.log(first(p) + ":" + first<number>([7, 2]));
console.log(orElse(undefined, 5), orElse(3, 5));
const inc: Fn<number> = (a) => a + 1;
const len: Fn<string, number> = (s) => s.length;
console.log(inc(1), len("abc"));
const rt: Route = { path: "/" };
console.log(total([[[rt, { id: 3 }]], ["x", "y"]]), total([[[rt, { id: 4 }]]]), total([[]]));
console.log(unwrap({ value: "v" }) + ":" + unwrap(null));
const w: Wrapped<boolean> = [true, 2];
const w2: Wrapped<boolean> = [undefined, 3];
console.log(w[0], w2[0], w[1] + w2[1]);
const m: Matcher<Route> = [/a/, [[[rt, { id: 1 }]]], [[[[rt, { id: 2 }]]]]];
console.log(m[1][0]?.[0]?.[1].id, m[0].test("a"));
