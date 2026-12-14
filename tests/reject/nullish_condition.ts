// error: types 'false' and 'true' have no overlap
function next(): boolean {
  return true;
}
function f(y: boolean | undefined): void {
  let b = false;
  if (y ?? (b = next())) {
    console.log("true");
  } else {
    if (b === true) console.log("b");
  }
}
f(undefined);
