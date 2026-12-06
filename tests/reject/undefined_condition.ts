// error: a condition must be of type 'boolean'
function f(x: boolean | undefined): void {
  if (x) console.log("yes");
}
f(true);
