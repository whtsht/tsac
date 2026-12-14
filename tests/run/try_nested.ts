class Failure {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

const log: string[] = [];

function nested(): void {
  try {
    try {
      throw new Failure(1);
    } catch (e) {
      log.push("inner catch " + (e as Failure).code);
      throw e;
    } finally {
      log.push("inner finally");
    }
  } catch (e) {
    log.push("outer catch " + typeof e);
  } finally {
    log.push("outer finally");
  }
}
nested();

function choose(flag: boolean, e: unknown): void {
  throw flag ? new Failure(2) : e;
}

for (const flag of [true, false]) {
  try {
    try {
      throw new Failure(3);
    } catch (e) {
      choose(flag, e);
    }
  } catch (e) {
    log.push("rethrown " + (e as Failure).code);
  }
}

function count(limit: number): number {
  let n = 0;
  let total = 0.5;
  try {
    for (let i = 0; i < limit; i++) {
      n = n + i;
      total = total * 2;
      if (i === 5) throw new Error("stop");
    }
  } catch {
    return n + total;
  }
  return -1;
}
log.push("count " + count(100));

const handlers: (() => string)[] = [];
for (let i = 0; i < 3; i++) {
  try {
    if (i !== 1) throw new Failure(i * 10);
  } catch (e) {
    handlers.push(() => typeof e + " " + (e as Failure).code);
  }
}
for (const h of handlers) log.push(h());

function describe(flag: boolean): string {
  let s: string | undefined = undefined;
  try {
    if (flag) throw new Error("no");
    s = "set";
  } catch {
    s = "caught";
  }
  return s;
}
log.push(describe(true) + " " + describe(false));

let caught = 0;
try {
  for (let i = 0; i < 100000; i++) {
    try {
      if (i % 2 === 0) throw new Error("even");
    } catch {
      caught++;
    }
  }
  throw new Failure(4);
} catch (e) {
  log.push("outer after " + caught + " " + (e as Failure).code);
}

for (const line of log) console.log(line);
