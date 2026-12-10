// End-to-end test runner.
//
// tests/run/*.ts and tests/throw/*.ts:
//   1. The file is run with `deno run -A` (a native binary has no permission checks) and the native
//      binary built by tsac is run, both in the repository root. Stdout, the exit code and the kind of
//      an uncaught exception must be equal.
//   2. For tests/run, Deno must exit with the code in the header `// exit: <code>` (0 without one).
//      For tests/throw, Deno must exit with code 1 because of an uncaught exception.
// tests/cast/*.ts:
//   A failed run-time type check, where tsac differs from JavaScript on purpose: an `as` check or the
//   check of an argument of a covariant instance of a generic class. Deno must run the file without an
//   exception; the native binary must print the same stdout and then exit with code 1 because of an
//   uncaught TypeError. The failing check must therefore be the last operation with an observable
//   effect.
// tests/reject/*.ts:
//   tsac must reject the file. The header comment `// error: <text>` gives a text that must appear in
//   tsac's diagnostics.
// The files are not type-checked by tsc: tsac's accepted programs need not be accepted by tsc.
// A subdirectory of these directories is one test of a program with several modules; its main.ts is the
// entry module (and holds the headers of a reject test).

import { listTests, Outcome, outputPath, root, run, runJobs } from "./common.ts";

const outDir = root + "out/tests/";

function exceptionKind(stderr: string): string {
  const m = /Uncaught (?:\(in promise\) )?(\w+)/.exec(stderr);
  return m === null ? "" : (m[1] ?? "");
}

// Compiles file with tsac, then runs it with Deno and as the compiled program. Returns undefined when
// the compilation fails.
async function buildAndRun(
  file: string,
  errors: string[],
): Promise<{ expected: Outcome; actual: Outcome } | undefined> {
  const exe = outputPath(outDir, file);
  const build = await run("deno", ["run", "-A", "src/main.ts", file, "-o", exe]);
  if (build.code !== 0) {
    errors.push("tsac failed:\n" + build.stderr);
    return undefined;
  }
  return { expected: await run("deno", ["run", "-A", file]), actual: await run(exe, []) };
}

async function testCast(file: string): Promise<string[]> {
  const errors: string[] = [];
  const runs = await buildAndRun(file, errors);
  if (runs === undefined) return errors;
  const { expected, actual } = runs;
  if (expected.code !== 0) errors.push("Deno exited with " + expected.code + ":\n" + expected.stderr);
  if (expected.stdout !== actual.stdout) {
    errors.push("stdout differs\n--- deno\n" + expected.stdout + "--- tsac\n" + actual.stdout);
  }
  if (actual.code !== 1 || exceptionKind(actual.stderr) !== "TypeError") {
    errors.push("tsac did not throw a TypeError (exit " + actual.code + "):\n" + actual.stderr);
  }
  return errors;
}

async function testRun(file: string, expectThrow: boolean): Promise<string[]> {
  const errors: string[] = [];
  const runs = await buildAndRun(file, errors);
  if (runs === undefined) return errors;
  const { expected, actual } = runs;
  const ek = exceptionKind(expected.stderr);
  const ak = exceptionKind(actual.stderr);
  if (expectThrow && (expected.code !== 1 || ek === "")) {
    errors.push("Deno did not throw (exit " + expected.code + "):\n" + expected.stderr);
  }
  const exitCode = Number(header(Deno.readTextFileSync(root + file), "exit") ?? "0");
  if (!expectThrow && expected.code !== exitCode) {
    errors.push("Deno exited with " + expected.code + ", expected " + exitCode + ":\n" + expected.stderr);
  }
  if (expected.stdout !== actual.stdout) {
    errors.push("stdout differs\n--- deno\n" + expected.stdout + "--- tsac\n" + actual.stdout);
  }
  if (expected.code !== actual.code) {
    errors.push("exit code differs: deno " + expected.code + ", tsac " + actual.code + "\n" + actual.stderr);
  }
  if (ek !== ak) errors.push("exception differs: deno '" + ek + "', tsac '" + ak + "'");
  return errors;
}

function header(src: string, key: string): string | undefined {
  for (const line of src.split("\n")) {
    const prefix = "// " + key + ":";
    if (line.startsWith(prefix)) return line.slice(prefix.length).trim();
  }
  return undefined;
}

async function testReject(file: string): Promise<string[]> {
  const errors: string[] = [];
  const src = Deno.readTextFileSync(root + file);
  const expectedError = header(src, "error");
  if (expectedError === undefined) return ["missing '// error:' header"];
  const build = await run("deno", ["run", "-A", "src/main.ts", file, "-o", outputPath(outDir, file)]);
  if (build.code !== 1) errors.push("tsac exit code is " + build.code + ", expected 1\n" + build.stderr);
  else if (!build.stderr.includes(expectedError)) {
    errors.push("diagnostics do not contain '" + expectedError + "':\n" + build.stderr);
  }
  return errors;
}

async function main(): Promise<void> {
  Deno.mkdirSync(outDir, { recursive: true });
  const jobs: { file: string; run: () => Promise<string[]> }[] = [];
  for (const f of listTests("tests/run")) jobs.push({ file: f, run: () => testRun(f, false) });
  for (const f of listTests("tests/throw")) jobs.push({ file: f, run: () => testRun(f, true) });
  for (const f of listTests("tests/cast")) jobs.push({ file: f, run: () => testCast(f) });
  for (const f of listTests("tests/reject")) jobs.push({ file: f, run: () => testReject(f) });
  const errors = await runJobs(jobs.map((j) => j.run), 8);
  const results = jobs.map((j, i) => ({ file: j.file, errors: errors[i] ?? [] }));
  results.sort((a, b) => a.file < b.file ? -1 : 1);
  let failed = 0;
  for (const r of results) {
    if (r.errors.length === 0) {
      console.log("ok   " + r.file);
    } else {
      failed += 1;
      console.log("FAIL " + r.file);
      for (const e of r.errors) console.log("  " + e.replace(/\n/g, "\n  "));
    }
  }
  console.log("\n" + (results.length - failed) + " passed, " + failed + " failed");
  if (failed > 0) Deno.exit(1);
}

await main();
