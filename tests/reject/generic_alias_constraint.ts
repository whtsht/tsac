// error: does not satisfy the constraint
type Pair<T extends number> = [T, number];
const p: Pair<string> = ["a", 1];
console.log(p);
