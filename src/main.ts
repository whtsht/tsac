// Command line driver: tsac <input.ts> -o <output> [--emit-c]
//
// Exit codes: 0 on success, 1 when the program is rejected, 2 on usage or C compiler errors.

import { compileToC } from "./compile.ts";
import { formatDiag } from "./diag.ts";
import { args, dirOfModule, exit, printErr, readTextFile, runCommand, writeTextFile } from "./sys.ts";

// Flags required for JavaScript number semantics: -ffp-contract=off forbids fused multiply-add,
// which would round differently from separate IEEE 754 operations.
// -fno-optimize-sibling-calls keeps a stack frame for every call, as V8 does (it does not eliminate
// tail calls); otherwise unbounded recursion in a tail call would loop forever instead of throwing a
// RangeError when the stack is exhausted.
// -Werror=sequence-point makes the build fail when the C compiler detects an expression whose
// evaluation order is undefined; such output would be a bug in the emitter.
const CFLAGS: string[] = [
  "-std=gnu11",
  "-O2",
  "-ffp-contract=off",
  "-fno-fast-math",
  "-fno-optimize-sibling-calls",
  "-Werror=sequence-point",
];

function usage(): void {
  printErr("usage: tsac <input.ts> -o <output> [--emit-c]");
  exit(2);
}

function main(): void {
  const argv = args();
  let input: string | undefined = undefined;
  let output: string | undefined = undefined;
  let emitOnly = false;
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a === "-o") {
      output = argv[i + 1];
      i += 2;
    } else if (a === "--emit-c") {
      emitOnly = true;
      i += 1;
    } else if (a !== undefined && input === undefined) {
      input = a;
      i += 1;
    } else {
      usage();
      return;
    }
  }
  if (input === undefined || output === undefined) {
    usage();
    return;
  }
  const src = readTextFile(input);
  if (src === undefined) {
    printErr("tsac: cannot read " + input);
    exit(2);
    return;
  }
  const result = compileToC(src);
  const c = result.c;
  if (c === undefined) {
    for (const d of result.diags) printErr(formatDiag(input, src, d));
    exit(1);
    return;
  }
  const cPath = emitOnly ? output : output + ".c";
  if (!writeTextFile(cPath, c)) {
    printErr("tsac: cannot write " + cPath);
    exit(2);
    return;
  }
  if (emitOnly) return;
  const runtime = dirOfModule() + "../runtime";
  const ccArgs = CFLAGS.concat(["-I", runtime, cPath, runtime + "/tsac.c", "-lgc", "-lm", "-o", output]);
  const cc = runCommand("cc", ccArgs);
  if (cc.code !== 0) {
    printErr(cc.stderr);
    printErr("tsac: C compilation failed");
    exit(2);
  }
}

main();
