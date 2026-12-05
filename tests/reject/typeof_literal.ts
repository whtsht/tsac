// error: This comparison appears to be unintentional
// tsc: reject
// tsc compares the literal with the type of typeof results (TS2367)
function f(x: number | string): void {
  if (typeof x === "nmber") console.log("never");
}
f(1);
