// error: generics are not supported yet
type Pair<A, B> = { first: A; second: B };
const p: Pair<number, string> = { first: 1, second: "a" };
console.log(p.first, p.second);
