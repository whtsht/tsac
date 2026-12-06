// error: Type '(x: number | string) => void' is not assignable to type '(x: number) => void'.
// tsc accepts this: the parameter types of function types are related contravariantly. tsac requires
// identical types, because the parameters have different C representations.
const f: (x: number | string) => void = (x) => console.log(typeof x);
const g: (x: number) => void = f;
g(1);
