// error: This comparison appears to be unintentional
function f(x: number | string): void {
  if (typeof x === "nmber") console.log("never");
}
f(1);
