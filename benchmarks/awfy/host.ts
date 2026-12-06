// Host operations of the benchmark harness. The JavaScript version uses Node's process object.

// Microseconds since an arbitrary point (process.hrtime in the JavaScript version)
export function nowMicros(): number {
  return performance.now() * 1000;
}

// The arguments after the script name (process.argv.slice(2))
export function args(): string[] {
  return Deno.args.slice();
}

// process.stdout.write
export function write(text: string): void {
  Deno.stdout.writeSync(new TextEncoder().encode(text));
}

// process.exit
export function exit(code: number): void {
  Deno.exit(code);
}
