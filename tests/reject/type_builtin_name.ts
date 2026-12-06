// error: Type alias name cannot be 'number'.
type number = string;
const x: number = "a";
console.log(x);
