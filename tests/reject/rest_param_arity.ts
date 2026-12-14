// error: Expected at least 1 arguments, but got 0.
function tag(name: string, ...parts: string[]): string {
  return name + parts.length;
}
console.log(tag());
