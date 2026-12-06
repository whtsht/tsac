import { Benchmark } from "./base.ts";
import * as base from "./base.ts";

class Sum extends Benchmark {
  override benchmark(): unknown {
    let s = 0;
    for (let i = 1; i <= 10; i += 1) s += i;
    return s;
  }

  override verify(result: unknown): boolean {
    return (result as number) === 55;
  }
}

class Wrong extends Benchmark {
  override benchmark(): unknown {
    return "no";
  }

  override verify(result: unknown, n: number): boolean {
    return typeof result === "string" && n > 0;
  }
}

function newInstance(name: string): base.Benchmark {
  if (name === "Sum") return new Sum();
  return new Wrong();
}

console.log(newInstance("Sum").run(3), newInstance("Wrong").run(2));
