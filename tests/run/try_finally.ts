class Failure {
  declare message: string;
  constructor(message: string) {
    this.message = message;
  }
}

function fail(n: number): number {
  if (n > 2) throw new Failure("too large: " + n);
  return n;
}

// The finally block runs after normal completion, after an exception and before a return.
function run(n: number): string {
  try {
    console.log("try", n);
    return "value " + fail(n);
  } catch (e) {
    return "caught " + (e as Failure).message;
  } finally {
    console.log("finally", n);
  }
}
console.log(run(1));
console.log(run(5));

// The returned value is computed before the finally block runs.
function counter(): number {
  let n = 1;
  try {
    return n;
  } finally {
    n = 2;
    console.log("n in finally", n);
  }
}
console.log(counter());

// A return in a finally block replaces the return and the exception of the try block.
function override(n: number): string {
  try {
    if (n > 0) throw new Failure("lost");
    return "from try";
  } finally {
    return "from finally";
  }
}
console.log(override(0) + ", " + override(1));

// The finally blocks run before break and continue, innermost first.
let log = "";
for (let i = 0; i < 5; i++) {
  try {
    try {
      if (i === 1) continue;
      if (i === 3) break;
      log += "body" + i + " ";
    } finally {
      log += "inner" + i + " ";
    }
  } finally {
    log += "outer" + i + " ";
  }
}
console.log(log);

// A break out of a switch inside a try block runs the finally block, and the loop goes on.
for (let i = 0; i < 2; i++) {
  switch (i) {
    case 0:
      try {
        break;
      } finally {
        console.log("finally in switch", i);
      }
    default:
      console.log("default", i);
  }
}

// An exception passes through try statements without a catch block, which run their finally blocks.
function deep(n: number): number {
  try {
    try {
      return fail(n);
    } finally {
      console.log("inner finally", n);
    }
  } finally {
    console.log("outer finally", n);
  }
}
try {
  deep(2);
  deep(4);
} catch (e) {
  console.log("caught", (e as Failure).message);
}

// An exception in a catch block runs the finally block before it leaves.
try {
  try {
    fail(9);
  } catch {
    throw new Failure("from catch");
  } finally {
    console.log("finally after catch");
  }
} catch (e) {
  console.log("caught", (e as Failure).message);
}

// A variable that is assigned only in the try block is definitely assigned after a try statement with a
// finally block but without a catch block.
function assigned(n: number): number {
  let x: number;
  try {
    x = fail(n) * 10;
  } finally {
    console.log("finally before use");
  }
  return x;
}
console.log(assigned(2));

// The values that a try block writes reach the finally block after an exception.
let progress = 0;
try {
  try {
    for (let i = 0; i < 10; i++) {
      progress = i;
      fail(i);
    }
  } finally {
    console.log("progress", progress);
  }
} catch {
  console.log("done");
}
