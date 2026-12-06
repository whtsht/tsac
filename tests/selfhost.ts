// Self-hosting test.
//
// 1. tsac, run by Deno, compiles src/main.ts into a native compiler.
// 2. Both compilers compile every test file and src/main.ts with --emit-c. The C code, the
//    diagnostics and the exit code must be equal. For src/main.ts, the native compiler then reproduces
//    its own C code. Building the native compiler again from that code would give the same compiler, so
//    the test does not do it.

import { listTests, root, run, runJobs } from "./common.ts";

const outDir = root + "out/selfhost/";
const nativeCompiler = outDir + "tsac";

function readIfExists(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

function removeIfExists(path: string): void {
  try {
    Deno.removeSync(path);
  } catch {
    // The file does not exist
  }
}

async function compare(file: string): Promise<string[]> {
  const base = outDir + file.replace(/\//g, "_").replace(/\.ts$/, "");
  const denoC = base + ".deno.c";
  const nativeC = base + ".native.c";
  removeIfExists(denoC);
  removeIfExists(nativeC);
  const expected = await run("deno", ["run", "-A", "src/main.ts", file, "-o", denoC, "--emit-c"]);
  const actual = await run(nativeCompiler, [file, "-o", nativeC, "--emit-c"]);
  const errors: string[] = [];
  if (expected.code !== actual.code) {
    errors.push(
      "exit code differs: deno " + expected.code + ", native " + actual.code + "\n" + actual.stderr,
    );
  }
  if (expected.stdout !== actual.stdout) {
    errors.push("stdout differs\n--- deno\n" + expected.stdout + "--- native\n" + actual.stdout);
  }
  if (expected.stderr !== actual.stderr) {
    errors.push("stderr differs\n--- deno\n" + expected.stderr + "--- native\n" + actual.stderr);
  }
  if (readIfExists(denoC) !== readIfExists(nativeC)) {
    errors.push("C code differs: " + denoC + " " + nativeC);
  }
  return errors;
}

async function main(): Promise<void> {
  Deno.mkdirSync(outDir, { recursive: true });
  const build = await run("deno", ["run", "-A", "src/main.ts", "src/main.ts", "-o", nativeCompiler]);
  if (build.code !== 0) {
    console.log("FAIL self-compilation of src/main.ts (exit " + build.code + ")");
    console.log("  " + build.stderr.replace(/\n/g, "\n  "));
    Deno.exit(1);
  }
  console.log("ok   self-compilation of src/main.ts");
  const files = ["src/main.ts"];
  for (const dir of ["tests/run", "tests/throw", "tests/cast", "tests/reject"]) {
    for (const f of listTests(dir)) files.push(f);
  }
  const errors = await runJobs(files.map((f) => () => compare(f)), 8);
  let failed = 0;
  for (let i = 0; i < files.length; i++) {
    const errs = errors[i] ?? [];
    if (errs.length === 0) continue;
    failed += 1;
    console.log("FAIL " + files[i]);
    for (const e of errs) console.log("  " + e.replace(/\n/g, "\n  "));
  }
  console.log(
    "\nnative compiler: " + (files.length - failed) + " of " + files.length +
      " files compiled as by Deno, " + failed + " differ",
  );
  if (failed > 0) Deno.exit(1);
}

await main();
