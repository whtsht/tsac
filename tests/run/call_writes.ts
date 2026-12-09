// A call keeps the narrowings of the properties that the called function, and the functions it can call,
// do not write
class Task {
  next: Task | null;
  count: number;
  constructor(next: Task | null) {
    this.next = next;
    this.count = 0;
  }
  isIdle(): boolean {
    return this.count > 1;
  }
  run(): Task | null {
    this.count += 1;
    return this.next;
  }
}

class Scheduler {
  current: Task | null;
  steps: number;
  constructor(first: Task) {
    this.current = first;
    this.steps = 0;
  }
  // Writes only steps
  step(): void {
    this.steps += 1;
  }
  schedule(): void {
    while (this.current !== null) {
      this.step();
      if (this.current.isIdle()) {
        this.current = this.current.next;
      } else {
        this.current = this.current.run();
      }
    }
  }
}

interface Box {
  v: number | undefined;
  w: number | undefined;
}

function clearW(b: Box): void {
  b.w = undefined;
}

// Mutual recursion that writes only w
function even(b: Box, n: number): boolean {
  if (n === 0) return true;
  clearW(b);
  return odd(b, n - 1);
}

function odd(b: Box, n: number): boolean {
  if (n === 0) return false;
  return even(b, n - 1);
}

function sumAfterCalls(b: Box, a: (number | undefined)[]): number {
  if (b.v !== undefined && a[0] !== undefined) {
    const parity = even(b, 3);
    return b.v + a[0] + (parity ? 1 : 0);
  }
  return 0;
}

const t2 = new Task(null);
const t1 = new Task(t2);
const s = new Scheduler(t1);
s.schedule();
console.log("steps", s.steps, t1.count, t2.count);
console.log(sumAfterCalls({ v: 1, w: 2 }, [3]));
