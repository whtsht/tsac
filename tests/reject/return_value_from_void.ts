// error: Type 'number' is not assignable to type 'void'.
function count(): number {
  return 1;
}
function run(): void {
  return count();
}
run();
