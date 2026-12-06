// error: Operator '+' cannot be applied to types 'number | undefined' and 'number'.
// tsc: reject
// A conditional expression used as a condition does not narrow by its branches
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
if (w > 0 ? x !== undefined : false) console.log(x + 1);
