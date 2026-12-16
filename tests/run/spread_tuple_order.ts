// The callee, the receiver and the arguments are evaluated in source order, the tuple where the spread is.
class Router {
  log: string[] = [];
  add(method: string, path: string, handler: number): void {
    this.log.push(method + " " + path + " " + handler);
  }
}
const router = new Router();
const order: string[] = [];
function tag<T>(name: string, value: T): T {
  order.push(name);
  return value;
}
function three(a: number, b: number, c: string): string {
  return a + "," + b + "," + c;
}
function maker(name: string): (a: number, b: string) => string {
  order.push(name);
  return (a: number, b: string) => name + a + b;
}
function main(): void {
  let x = 1;
  const h = (): [number, string] => {
    x = 100;
    return [2, "c"];
  };
  console.log(three(x, ...h()));
  let y: number | undefined = 1;
  const k = (): [number, string] => {
    y = undefined;
    return [3, "d"];
  };
  if (y !== undefined) console.log(three(y, ...k()));
}
main();
tag("router", router).add(...tag("route", ["PUT", "/c", 3] as [string, string, number]));
console.log(router.log.join(";"));
console.log(maker("f")(...tag("args", [1, "a"] as [number, string])));
const twoAndOne: [number, number] = [4, 5];
const last: [string] = ["e"];
console.log(three(...twoAndOne, ...last));
console.log(three(tag("a", 6), ...tag("b", [7, "g"] as [number, string])));
console.log(order.join(","));
