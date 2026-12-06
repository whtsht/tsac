// error: Type '"x"' is not assignable to type 'number | undefined'.
const a: (number | undefined)[] = [1];
a[0] = "x";
