// An omitted optional parameter is undefined; passing undefined explicitly is the same
function greet(name: string, greeting?: string): string {
  return (greeting ?? "Hello") + ", " + name;
}
console.log("greet:", greet("a"), greet("b", "Hi"), greet("c", undefined));

function count(n?: number, step?: number): number {
  if (n === undefined) return -1;
  return step === undefined ? n : n * step;
}
console.log(count(), count(3), count(3, 2));
