class HttpFailure extends Error {
  readonly status: number;
  constructor(status: number, message?: string, cause?: unknown) {
    super(message, { cause: cause });
    this.name = "HttpFailure";
    this.status = status;
  }
}

class Plain extends Error {}

function toError(e: unknown): Error {
  return e instanceof Error ? e : new Error(typeof e === "string" ? e : undefined, { cause: e });
}

function describe(e: unknown): string {
  if (e instanceof HttpFailure) return "http " + e.status + " " + e.message;
  if (e instanceof Error) return "error " + e.name + " " + e.message;
  return "other";
}

const a = new Error("boom");
console.log("a", a.message, a.name, a.toString(), a instanceof Error);
const b = new Error();
console.log("b", "[" + b.message + "]", b.toString());
const c: Error = Error("called");
console.log(c.message);
const p = new Plain("p");
console.log("p", p.name, p.message, p.toString(), p instanceof Plain, p instanceof Error);
const thrown: unknown[] = [new HttpFailure(404, "missing"), new Plain("plain"), new Error("e"), "text", 3];
for (const t of thrown) {
  try {
    throw t;
  } catch (e) {
    console.log(describe(e) + "|" + toError(e).message);
  }
}
const inner = new Error("inner");
const outer = new HttpFailure(500, undefined, inner);
console.log("outer", (outer.cause as Error) === inner, "[" + outer.message + "]", outer.toString());
let last: Error | undefined = undefined;
try {
  throw new Error("last");
} catch (e) {
  last = e as Error;
}
console.log(last === undefined ? "none" : last.message);
abstract class Shape {
  abstract area(): number;
}
class Sq extends Shape {
  area(): number {
    return 4;
  }
}
console.log(new Sq().area());
