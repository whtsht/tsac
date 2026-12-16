interface Route {
  path: string;
}
interface Idx {
  id: number;
}
interface Params {
  id: number;
}
type Handler = (x: number) => number;
type Result = [[[Handler, Route], Idx][], string[]] | [[[Handler, Route], Params][]];
class Req {
  routeIndex = 0;
  result: Result;
  constructor(r: Result = [[]]) {
    this.result = r;
  }
  idx(): number {
    const hit = this.result[0][this.routeIndex];
    if (hit === undefined) return -1;
    const params = hit[1];
    const stash = this.result[1];
    return stash ? stash.length + params.id : params.id;
  }
}
const h: Handler = (x) => x + 1;
const rt: Route = { path: "/" };
const r1 = new Req([[[[h, rt], { id: 3 }]], ["a"]]);
console.log(r1.idx());
const r2 = new Req([[[[h, rt], { id: 7 }]]]);
console.log(r2.idx());
console.log(new Req().idx());
const res = r1.result;
if (res[0].length === 1) console.log(res[0][0]?.[0][0](4));
