class Failure {
  declare code: number;
  constructor(code: number) {
    this.code = code;
  }
}

function fail(kind: number): number {
  if (kind === 0) throw new Error("plain");
  if (kind === 1) throw new Failure(7);
  if (kind === 2) {
    const a = new Array<number | undefined>(kind - 3);
    return a.length;
  }
  return kind;
}

for (let k = 0; k < 4; k++) {
  try {
    console.log("result", fail(k));
  } catch (e) {
    console.log("caught", k, typeof e);
  }
}

try {
  fail(1);
} catch (e) {
  const f = e as Failure;
  console.log("code", f.code);
}

try {
  fail(0);
} catch {
  console.log("caught without a binding");
}

function firstFailing(kinds: number[]): number {
  for (const k of kinds) {
    try {
      fail(k);
      continue;
    } catch {
      return k;
    }
  }
  return -1;
}
console.log(firstFailing([3, 4, 1, 0]), firstFailing([5]));
