// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: reject
// tsc does not narrow through a const whose initializer is a conditional expression
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
const ok = w > 0 ? x !== undefined : false;
if (ok) console.log(x + 1);
