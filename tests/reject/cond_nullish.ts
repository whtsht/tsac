// error: Right operand of ?? is unreachable because the left operand is never nullish.
// tsc: reject
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
console.log((w > 0 ? 1 : 2) ?? 3);
