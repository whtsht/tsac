const GET_RESULT: unique symbol = Symbol();
const COUNT = Symbol("count");
const LABEL = Symbol();
const TAG = Symbol();

class Request {
  private values: string[] = [];
  [TAG]: number = 7;
  private label = "none";
  add(v: string): void {
    this.values.push(v);
  }
  get [GET_RESULT](): string[] {
    return this.values;
  }
  [COUNT](): number {
    return this.values.length;
  }
  get [LABEL](): string {
    return this.label;
  }
  set [LABEL](v: string) {
    this.label = v;
  }
}

const r = new Request();
r.add("a");
r.add("b");
console.log(r[GET_RESULT].join("-"));
console.log(r[COUNT]());
console.log(r[TAG]);
r[TAG] = 8;
console.log(r[TAG]);
console.log(r[LABEL]);
r[LABEL] = "set";
console.log(r[LABEL]);

function count(x: Request): number {
  return x[COUNT]() + x[TAG];
}
console.log(count(r));
