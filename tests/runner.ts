// End-to-end test runner.
//
// tests/run/*.ts and tests/throw/*.ts:
//   1. The file is run with `deno run -A` (a native binary has no permission checks) and the native
//      binary built by tsac is run, both in the repository root. Stdout, the exit code and the kind of
//      an uncaught exception must be equal.
//   2. For tests/run, Deno must exit with the code in the header `// exit: <code>` (0 without one).
//      For tests/throw, Deno must exit with code 1 because of an uncaught exception.
// tests/cast/*.ts:
//   A failed `as` check, the one place where tsac differs from JavaScript on purpose. Deno must run the
//   file without an exception; the native binary must print the same stdout and then exit with code 1
//   because of an uncaught TypeError. The failing `as` must therefore be the last operation with an
//   observable effect.
// tests/reject/*.ts:
//   tsac must reject the file. The header comment `// error: <text>` gives a text that must appear in
//   tsac's diagnostics.
// The files are not type-checked by tsc: tsac's accepted programs need not be accepted by tsc.
// A subdirectory of these directories is one test of a program with several modules; its main.ts is the
// entry module (and holds the headers of a reject test).

const root = new URL("..", import.meta.url).pathname;
const outDir = root + "out/tests/";

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(cmd: string, args: string[]): Promise<Outcome> {
  const out = await new Deno.Command(cmd, { args: args, cwd: root, env: { NO_COLOR: "1" } }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

function exceptionKind(stderr: string): string {
  const m = /Uncaught (?:\(in promise\) )?(\w+)/.exec(stderr);
  return m === null ? "" : (m[1] ?? "");
}

function listTests(dir: string): string[] {
  const files: string[] = [];
  try {
    for (const e of Deno.readDirSync(root + dir)) {
      if (e.isFile && e.name.endsWith(".ts")) files.push(dir + "/" + e.name);
      if (e.isDirectory) files.push(dir + "/" + e.name + "/main.ts");
    }
  } catch {
    return [];
  }
  return files.sort();
}

async function testCast(file: string): Promise<string[]> {
  const errors: string[] = [];
  const exe = outDir + file.replace(/\//g, "_").replace(/\.ts$/, "");
  const build = await run("deno", ["run", "-A", "src/main.ts", file, "-o", exe]);
  if (build.code !== 0) {
    errors.push("tsac failed:\n" + build.stderr);
    return errors;
  }
  const expected = await run("deno", ["run", "-A", file]);
  const actual = await run(exe, []);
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
  const exe = outDir + file.replace(/\//g, "_").replace(/\.ts$/, "");
  const build = await run("deno", ["run", "-A", "src/main.ts", file, "-o", exe]);
  if (build.code !== 0) {
    errors.push("tsac failed:\n" + build.stderr);
    return errors;
  }
  const expected = await run("deno", ["run", "-A", file]);
  const actual = await run(exe, []);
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
  const exe = outDir + file.replace(/\//g, "_").replace(/\.ts$/, "");
  const build = await run("deno", ["run", "-A", "src/main.ts", file, "-o", exe]);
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
  const results: { file: string; errors: string[] }[] = [];
  let next = 0;
  const workers: Promise<void>[] = [];
  for (let w = 0; w < 8; w++) {
    workers.push((async () => {
      while (next < jobs.length) {
        const job = jobs[next];
        next += 1;
        if (job === undefined) break;
        results.push({ file: job.file, errors: await job.run() });
      }
    })());
  }
  await Promise.all(workers);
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
