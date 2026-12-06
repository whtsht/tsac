// error: This comparison appears to be unintentional because the types '"a" | "b"' and '"c"' have no overlap.
// tsc: reject
let w: number = 1;
if (w > 3) w = 2;
let x: number | undefined = undefined;
if (w > 0) x = 5;
const k = w > 0 ? "a" : "b";
if (k === "c") console.log(k);
