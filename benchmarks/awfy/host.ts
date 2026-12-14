// Host operations of the benchmark harness. The JavaScript version uses Node's process object. zelk
// implements each function as the runtime function that src/checker/intrinsics.ts names for it.

// Microseconds since an arbitrary point (process.hrtime in the JavaScript version)
// @zelk-intrinsic
export function nowMicros(): number {
  return performance.now() * 1000;
}

// The arguments after the script name (process.argv.slice(2))
// @zelk-intrinsic
export function args(): string[] {
  return Deno.args.slice();
}

// process.stdout.write
// @zelk-intrinsic
export function write(text: string): void {
  Deno.stdout.writeSync(new TextEncoder().encode(text));
}

// process.exit
// @zelk-intrinsic
export function exit(code: number): void {
  Deno.exit(code);
}
