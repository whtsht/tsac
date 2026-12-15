import { compileFile } from "./compile.ts";
import { formatDiag } from "./diag.ts";
import { args, dirOfModule, exit, printErr, readTextFile, runCommand, writeTextFile } from "./sys.ts";

const CFLAGS: string[] = [
  "-std=gnu11",
  "-O2",
  "-ffp-contract=off",
  "-fno-fast-math",
  "-fno-optimize-sibling-calls",
  "-Werror=sequence-point",
];

// The sources of QuickJS's regular expression engine, linked into programs that use RegExp.
const REGEXP_SOURCES: string[] = ["cutils.c", "libregexp.c", "libunicode.c"];

function usage(): void {
  printErr("usage: zelk <input.ts> -o <output> [--emit-c]");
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
  const result = compileFile(input);
  if (result.files.length === 0) {
    printErr("zelk: cannot read " + input);
    exit(2);
    return;
  }
  const c = result.c;
  if (c === undefined) {
    for (const d of result.diags) printErr(formatDiag(result.files, d));
    exit(1);
    return;
  }
  const cPath = emitOnly ? output : output + ".c";
  if (!writeTextFile(cPath, c)) {
    printErr("zelk: cannot write " + cPath);
    exit(2);
    return;
  }
  if (emitOnly) return;
  const runtime = dirOfModule() + "../runtime";
  const defines: string[] = [];
  const sources = [cPath, runtime + "/zelk.c"];
  if (c.includes("zelk_regexp_")) {
    if (readTextFile(runtime + "/quickjs/libregexp.c") === undefined) {
      printErr("zelk: runtime/quickjs is missing; run `git submodule update --init`");
      exit(2);
      return;
    }
    defines.push("-DZELK_REGEXP");
    for (const f of REGEXP_SOURCES) sources.push(runtime + "/quickjs/" + f);
  }
  const ccArgs = CFLAGS.concat(defines).concat(["-I", runtime]).concat(sources).concat([
    "-lgc",
    "-lm",
    "-o",
    output,
  ]);
  const cc = runCommand("cc", ccArgs);
  if (cc.code !== 0) {
    printErr(cc.stderr);
    printErr("zelk: C compilation failed");
    exit(2);
  }
}

main();
