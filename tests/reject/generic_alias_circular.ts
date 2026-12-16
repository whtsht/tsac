// error: a type alias that refers to itself through an array or Map type is not supported yet
type L<T> = [T, L<T>] | null;
const l: L<number> = [1, null];
console.log(l === null ? 0 : l[0]);
