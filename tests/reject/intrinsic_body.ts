// error: the declaration of the intrinsic function 'exit' differs from the one tsac implements
// tsc: accept
// @tsac-intrinsic
function exit(code: number): void {
  Deno.exit(code + 1);
}
exit(0);
