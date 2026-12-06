export class Benchmark {
  run(n: number): boolean {
    for (let i = 0; i < n; i += 1) {
      if (!this.verify(this.benchmark(), n)) return false;
    }
    return true;
  }

  benchmark(): unknown {
    throw new Error("subclass responsibility");
  }

  verify(_result: unknown, _n: number): boolean {
    throw new Error("subclass responsibility");
  }
}
