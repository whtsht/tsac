// error: a string first argument must be a literal without '%'
function show(s: string): void {
  console.log(s, 1);
}
show("%d");
