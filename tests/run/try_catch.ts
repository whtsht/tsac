class Failure {
  declare message: string;
  constructor(message: string) {
    this.message = message;
  }
}

class ParseFailure extends Failure {}

function check(n: number): number {
  if (n > 2) throw new ParseFailure("too large: " + n);
  return n * 2;
}

function messageOf(e: unknown): string {
  return (e as Failure).message;
}

// An exception that a called function throws.
for (const n of [1, 3]) {
  try {
    console.log("result", check(n));
  } catch (e) {
    console.log("caught", messageOf(e));
  }
}

// A catch block without a binding, and an exception that the runtime throws.
try {
  console.log("ab".repeat(-1));
} catch {
  console.log("repeat failed");
}
try {
  new Array<number | undefined>(-1);
} catch (e) {
  console.log("new Array failed:", typeof e);
}

// The caught value is the thrown value.
const thrown = new Failure("same");
try {
  throw thrown;
} catch (e) {
  console.log("same value:", (e as Failure) === thrown);
}

// Variables that the try block writes keep their values in the catch block.
let steps = 0;
let last = "none";
try {
  for (let i = 0; i < 10; i++) {
    steps += 1;
    last = "step " + i;
    check(i);
  }
} catch {
  console.log("stopped after", steps, last);
}

// A rethrown exception reaches the enclosing try statement.
function rethrow(n: number): number {
  try {
    return check(n);
  } catch (e) {
    console.log("rethrow", messageOf(e));
    throw e;
  }
}
try {
  rethrow(1);
  rethrow(7);
  console.log("not reached");
} catch (e) {
  console.log("outer", messageOf(e));
}

// An exception in a catch block leaves it, and a later throw finds the restored handler.
function nested(n: number): string {
  try {
    try {
      check(n);
      return "inner ok";
    } catch {
      throw new Failure("from the catch block");
    }
  } catch (e) {
    return "outer " + messageOf(e);
  }
}
console.log(nested(1));
console.log(nested(5));
try {
  check(9);
} catch (e) {
  console.log("handler restored", messageOf(e));
}

// break and continue leave a try block inside a loop.
let total = 0;
for (let i = 0; i < 6; i++) {
  try {
    if (i === 1) continue;
    if (i === 4) break;
    total += check(i);
  } catch {
    total += 100;
  }
}
console.log("total", total);

// A small function with a try statement, which the optimizer can inline.
function safeCheck(n: number): number {
  try {
    return check(n);
  } catch {
    return -1;
  }
}
console.log(safeCheck(1) + safeCheck(2) + safeCheck(3));
