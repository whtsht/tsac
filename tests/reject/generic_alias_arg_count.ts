// error: Generic type 'Pair<T>' requires 1 type argument(s).
type Pair<T> = [T, number];
const p: Pair = [1, 2];
console.log(p);
