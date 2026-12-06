// All host (Deno) dependent operations live in this file.
// tsac compiles a function marked `// @tsac-intrinsic` into a call to a runtime function that behaves as
// the body does under `deno run -A`. tsac accepts such a declaration only if its text is the one
// that tsac implements (src/checker/intrinsics.ts), and does not parse the body.

// @tsac-intrinsic
export function numberFromString(text: string): number {
  return Number(text);
}

export function numberToString(n: number): string {
  return "" + n;
}

export function stringFromCharCodes(codes: number[]): string {
  let out = "";
  for (const c of codes) {
    out += String.fromCharCode(c);
  }
  return out;
}

// @tsac-intrinsic
export function readTextFile(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

// @tsac-intrinsic
export function writeTextFile(path: string, text: string): boolean {
  try {
    Deno.writeTextFileSync(path, text);
    return true;
  } catch {
    return false;
  }
}

// @tsac-intrinsic
export function args(): string[] {
  return Deno.args.slice();
}

// @tsac-intrinsic
export function printErr(text: string): void {
  console.error(text);
}

export function print(text: string): void {
  console.log(text);
}

// @tsac-intrinsic
export function exit(code: number): void {
  Deno.exit(code);
}

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

// @tsac-intrinsic
export function runCommand(cmd: string, cmdArgs: string[]): CommandResult {
  const out = new Deno.Command(cmd, { args: cmdArgs }).outputSync();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
}

// @tsac-intrinsic
export function currentDirectory(): string {
  return Deno.cwd();
}

// @tsac-intrinsic
export function dirOfModule(): string {
  return new URL(".", import.meta.url).pathname;
}
