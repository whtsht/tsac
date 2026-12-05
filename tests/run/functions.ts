// Recursion, mutual recursion, void functions and calls before declaration.
console.log(fib(20), isEven(10), isEven(7));

function fib(n: number): number {
  if (n < 2) {
    return n;
  }
  return fib(n - 1) + fib(n - 2);
}

function isEven(n: number): boolean {
  if (n === 0) return true;
  return isOdd(n - 1);
}

function isOdd(n: number): boolean {
  if (n === 0) return false;
  return isEven(n - 1);
}

function report(label: number, ok: boolean): void {
  if (!ok) {
    console.log(label, 0);
    return;
  }
  console.log(label, ok);
}

function loopForever(): number {
  while (true) {
    return 42;
  }
}

report(1, true);
report(2, fib(10) === 55);
console.log(loopForever());
