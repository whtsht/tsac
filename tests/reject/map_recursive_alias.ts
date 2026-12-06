// error: a type alias that refers to itself through an array or Map type is not supported yet
// tsc: accept
type T = Map<string, T>;
const m: T = new Map();
console.log(m.size);
