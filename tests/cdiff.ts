// Generated C comparison.
//
// Builds a native compiler from the base revision (the merge base of HEAD and origin/main unless --base
// names one) in a git worktree and another from the working tree. Both compile every test file, the AWFY
// harness and src/main.ts with --emit-c. A file differs when its C code, its diagnostics or the exit code
// of the compiler differ; a unified diff of each such file is written to out/cdiff/.
// Exits with 1 when a file differs. A refactoring must not change the C code of any file; for other
// changes the list shows which programs a change reaches.
//
// usage: deno run -A tests/cdiff.ts [--base <rev>]

import { checkoutBase, listTests, outputPath, resolveBase, root, run, runJobs } from "./common.ts";

const outDir = root + "out/cdiff/";

async function buildCompiler(srcRoot: string, exe: string): Promise<void> {
  const r = await run("deno", ["run", "-A", "src/main.ts", "src/main.ts", "-o", exe], srcRoot);
  if (r.code !== 0) throw new Error("building the compiler in " + srcRoot + " failed:\n" + r.stderr);
}

function readIfExists(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

async function compare(file: string, baseExe: string, headExe: string): Promise<boolean> {
  const base = outputPath(outDir, file);
  const baseC = base + ".base.c";
  const headC = base + ".head.c";
  for (const p of [baseC, headC, base + ".diff"]) {
    try {
      Deno.removeSync(p);
    } catch {
      // The file does not exist
    }
  }
  const b = await run(baseExe, [file, "-o", baseC, "--emit-c"]);
  const h = await run(headExe, [file, "-o", headC, "--emit-c"]);
  const same = b.code === h.code && b.stderr === h.stderr && readIfExists(baseC) === readIfExists(headC);
  if (!same) {
    const d = await run("diff", ["-u", "--label", "base", "--label", "head", baseC, headC]);
    const header = "exit code: base " + b.code + ", head " + h.code + "\n" +
      (b.stderr === h.stderr ? "" : "--- base stderr\n" + b.stderr + "--- head stderr\n" + h.stderr);
    Deno.writeTextFileSync(base + ".diff", header + d.stdout);
  }
  return same;
}

async function main(): Promise<void> {
  const i = Deno.args.indexOf("--base");
  const commit = await resolveBase(i < 0 ? undefined : Deno.args[i + 1]);
  Deno.mkdirSync(outDir, { recursive: true });
  const baseExe = outDir + "tsac.base";
  const headExe = outDir + "tsac.head";
  await Promise.all([buildCompiler(await checkoutBase(commit), baseExe), buildCompiler(root, headExe)]);
  const files = ["src/main.ts", "benchmarks/awfy/harness.ts"];
  for (const dir of ["tests/run", "tests/throw", "tests/cast", "tests/reject"]) {
    for (const f of listTests(dir)) files.push(f);
  }
  const same = await runJobs(files.map((f) => () => compare(f, baseExe, headExe)), 8);
  const differ = files.filter((_, k) => !same[k]);
  for (const f of differ) console.log("differs " + f + "  " + outputPath(outDir, f) + ".diff");
  console.log(
    "\nbase " + commit.slice(0, 12) + ": " + differ.length + " of " + files.length + " files differ",
  );
  if (differ.length > 0) Deno.exit(1);
}

await main();
