// error: Right operand of ?? is unreachable because the left operand is never nullish.
let x = 1;
const y = (x = 2) ?? 3;
console.log(y);
