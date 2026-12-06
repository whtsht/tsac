// error: Argument of type 'string' is not assignable to parameter of type '"x" | "y"'.
type Kind = "x" | "y";
const a: Kind[] = ["x"];
const s: string = "z";
console.log(a.includes(s));
