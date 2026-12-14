// error: the declaration of the intrinsic function 'numberFromString' differs from the one zelk implements
// @zelk-intrinsic
function numberFromString(text: string): number | undefined {
  return Number(text);
}
console.log(numberFromString("1"));
