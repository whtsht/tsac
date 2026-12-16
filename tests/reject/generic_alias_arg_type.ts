// error: not assignable
type Maybe<T> = T | undefined;
const m: Maybe<number> = "x";
console.log(m);
