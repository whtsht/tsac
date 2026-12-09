// error: generics are not supported yet
type Maybe<T> = T | null;
const m: Maybe<number> = 1;
console.log(m);
