// error: the declaration of the intrinsic function 'exit' differs from the one zelk implements
// @zelk-intrinsic
function exit(code: number): void {
  Deno.exit(code + 1);
}
exit(0);
