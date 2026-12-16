// A spread argument for a rest parameter is evaluated after the receiver and the arguments in front of it.
const log: string[] = [];
class C {
  m(...r: number[]): number {
    return r.length;
  }
}
function getObj(): C {
  log.push("obj");
  return new C();
}
function tup(): [number, number] {
  log.push("tup");
  return [1, 2];
}
console.log(getObj().m(...tup()));
console.log(log.join(","));

function f(a: number, ...r: number[]): string {
  return a + ":" + r.length;
}
function main(): void {
  let x = 1;
  const g = (): [number, number] => {
    x = 100;
    return [2, 3];
  };
  console.log(f(x, ...g()));
}
main();
