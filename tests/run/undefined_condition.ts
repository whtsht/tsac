// boolean | undefined as a condition is converted with ToBoolean
function f(x: boolean | undefined): void {
  if (x) console.log("yes");
}
f(true);
