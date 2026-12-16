// error: Type '1' is not assignable to type 'string | undefined'.
type Maybe<T> = T | undefined;
const m: Maybe<string> = 1;
console.log(m);
