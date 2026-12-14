// @zelk-intrinsic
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

// @zelk-intrinsic
export function readTextFile(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

// @zelk-intrinsic
export function writeTextFile(path: string, text: string): boolean {
  try {
    Deno.writeTextFileSync(path, text);
    return true;
  } catch {
    return false;
  }
}

// @zelk-intrinsic
export function args(): string[] {
  return Deno.args.slice();
}

// @zelk-intrinsic
export function printErr(text: string): void {
  console.error(text);
}

export function print(text: string): void {
  console.log(text);
}

// @zelk-intrinsic
export function exit(code: number): void {
  Deno.exit(code);
}

export interface CommandResult {
  code: number;
  stdout: string;
  stderr: string;
}

// @zelk-intrinsic
export function runCommand(cmd: string, cmdArgs: string[]): CommandResult {
  const out = new Deno.Command(cmd, { args: cmdArgs }).outputSync();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
}

// @zelk-intrinsic
export function currentDirectory(): string {
  return Deno.cwd();
}

// @zelk-intrinsic
export function dirOfModule(): string {
  return new URL(".", import.meta.url).pathname;
}
