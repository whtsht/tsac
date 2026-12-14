// error: Catch clause variable type annotation must be 'any' or 'unknown' if specified.
try {
  console.log(1);
} catch (e: string) {
  console.log(e.length);
}
