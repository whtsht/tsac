// error: a catch clause variable type annotation must be 'unknown'
try {
  console.log(1);
} catch (e: string) {
  console.log(e);
}
