const log: string[] = [];

function normal(): number {
  try {
    log.push("body");
  } finally {
    log.push("finally");
  }
  return 1;
}

function returned(): number {
  let n = 1;
  try {
    return n;
  } finally {
    n = 2;
    log.push("finally after return " + n);
  }
}

function overridden(): number {
  try {
    return 1;
  } finally {
    log.push("overriding");
    return 2;
  }
}

function evaluatedFirst(): string {
  let s = "before";
  try {
    return s + "!";
  } finally {
    s = "after";
  }
}

function throwing(): void {
  try {
    throw new Error("x");
  } finally {
    log.push("finally on throw");
  }
}

function breakOverridesReturn(): number {
  while (true) {
    try {
      return 1;
    } finally {
      break;
    }
  }
  return 2;
}

function caught(): number {
  try {
    throw new Error("y");
  } catch {
    log.push("catch");
    return 3;
  } finally {
    log.push("finally after catch");
  }
}

console.log(normal(), returned(), overridden(), evaluatedFirst(), breakOverridesReturn(), caught());
try {
  throwing();
} catch {
  log.push("caught after finally");
}

for (let i = 0; i < 5; i++) {
  try {
    if (i === 1) continue;
    if (i === 3) break;
    log.push("loop " + i);
  } finally {
    log.push("finally " + i);
  }
}

let j = 0;
while (j < 4) {
  j++;
  try {
    if (j % 2 === 0) throw new Error("even");
    log.push("odd " + j);
  } catch {
    log.push("continue " + j);
    continue;
  } finally {
    log.push("end " + j);
  }
  log.push("after " + j);
}

while (true) {
  try {
    try {
      break;
    } finally {
      log.push("inner");
    }
  } finally {
    log.push("outer");
  }
}

for (const k of [1, 2]) {
  try {
    switch (k) {
      case 1:
        log.push("case 1");
        break;
      default:
        log.push("default");
    }
    log.push("after switch " + k);
  } finally {
    log.push("finally " + k);
  }
}

for (const line of log) console.log(line);
