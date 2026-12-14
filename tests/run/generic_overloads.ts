class Req {
  declare data: string[];
  constructor() {
    this.data = ["x", "y"];
  }

  param<K extends string>(key: K): string;
  param(): string[];
  param(key?: string): string | string[] {
    return key === undefined ? this.data : key + "=" + this.data.length;
  }

  echo<T>(value: T): T;
  echo<T>(value: T, times: number): string;
  echo(value: unknown, times?: number): unknown {
    if (times === undefined) return value;
    return typeof value + "*" + times;
  }
}

const r = new Req();
const id: string = r.param("id");
const all: string[] = r.param();
console.log("param", id, all.join(","));
const n: number = r.echo(4);
const s: string = r.echo("s");
const t: string = r.echo(true, 3);
console.log("echo", n + 1, s, t);
