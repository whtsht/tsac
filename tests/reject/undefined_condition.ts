// error: a condition must be of type 'boolean'
// tsc: accept
function f(x: boolean | undefined): void {
  if (x) console.log("yes");
}
f(true);
