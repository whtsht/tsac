// error: Right operand of ?? is unreachable because the left operand is never nullish.
// tsc: reject
// tsc decides from the syntax of the left operand alone (TS2869)
let x = 1;
const y = (x = 2) ?? 3;
console.log(y);
