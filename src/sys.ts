// All host (Deno) dependent operations live in this file.
// When self-hosting, functions marked `// @tsac-intrinsic` will be replaced with runtime functions.

// @tsac-intrinsic
export function numberFromString(text: string): number {
  return Number(text);
}

// @tsac-intrinsic
export function numberToString(n: number): string {
  return String(n);
}

// @tsac-intrinsic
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

// @tsac-intrinsic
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
export function dirOfModule(): string {
  return new URL(".", import.meta.url).pathname;
}
