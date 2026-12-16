function add(a: number, b: string): string {
  return a + b;
}
function rest(a: number, ...more: number[]): number {
  let s = a;
  for (const m of more) s += m;
  return s;
}
function show(a: number[]): string {
  let s = "";
  for (const x of a) s += x + ",";
  return s;
}
class Router {
  log: string[] = [];
  add(method: string, path: string, handler: number): void {
    this.log.push(method + " " + path + " " + handler);
  }
}

const t: [number, string] = [1, "x"];
console.log(add(...t));

const routes: [string, string, number][] = [["GET", "/a", 1], ["POST", "/b", 2]];
const router = new Router();
for (let i = 0; i < routes.length; i++) router.add(...(routes[i] as [string, string, number]));
console.log(router.log.join(";"));

class Counter {
  n = 0;
  next(): [number, string] {
    this.n++;
    return [this.n, "!"];
  }
}
const counter = new Counter();
console.log(add(...counter.next()) + " " + counter.n);

const pair: [number, number] = [2, 3];
console.log(rest(...pair), rest(1, ...pair));

const nums: number[] = [1];
nums.push(0, ...pair);
nums.push(7, 8);
console.log(show(nums));
const both: number[] = [1, 2];
both.push(9, ...both);
console.log(show(both));
console.log(nums.push(), nums.length);
