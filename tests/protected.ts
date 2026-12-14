// Compares the base revision (the merge base of HEAD and origin/main unless --base names one) with the
// working tree, uncommitted and untracked files included, and prints one line for each change that needs
// the owner's approval:
//   protected <added|changed|deleted|renamed> <path>   a file under PROTECTED
//   test removed <test>                                 an e2e test of the base is missing
//   test renamed <test> -> <path>                       an e2e test of the base has moved
//   test header <test> <base header> -> <header>        its `// error:` or `// exit:` header differs
// Always exits with 0.
//
// usage: deno run -A tests/protected.ts [--base <rev>]

import { header, resolveBase, root, run, TEST_DIRS } from "./common.ts";

const PROTECTED_DIRS = ["benchmarks/awfy/"];

const PROTECTED_FILES = [
  "benchmarks/bench.ts",
  "tests/common.ts",
  "tests/runner.ts",
  "tests/selfhost.ts",
  "tests/cdiff.ts",
  "tests/protected.ts",
  "deno.json",
];

const HEADER_KEYS = ["error", "exit"];

type Change =
  | { status: "added"; to: string }
  | { status: "deleted"; from: string }
  | { status: "changed"; from: string; to: string }
  | { status: "renamed"; from: string; to: string };

async function git(args: string[], env: Record<string, string> = {}): Promise<string> {
  const r = await run("git", args, root, env);
  if (r.code !== 0) throw new Error("git " + args.join(" ") + " failed:\n" + r.stderr);
  return r.stdout;
}

function isProtected(path: string): boolean {
  return PROTECTED_FILES.includes(path) || PROTECTED_DIRS.some((d) => path.startsWith(d));
}

function isTest(path: string): boolean {
  return TEST_DIRS.some((d) => {
    if (!path.startsWith(d + "/")) return false;
    const rest = path.slice(d.length + 1).split("/");
    return rest.length === 1 ? path.endsWith(".ts") : rest.length === 2 && rest[1] === "main.ts";
  });
}

// The diff is taken in a temporary copy of the index to which `git add -A` adds the working tree, so
// that untracked files and renames to them are found while the real index stays unchanged.
async function changes(base: string): Promise<Change[]> {
  const real = (await git(["rev-parse", "--path-format=absolute", "--git-path", "index"])).trim();
  const dir = Deno.makeTempDirSync();
  let fields: string[];
  try {
    Deno.copyFileSync(real, dir + "/index");
    const env = { GIT_INDEX_FILE: dir + "/index" };
    await git(["add", "-A"], env);
    const diff = await git(["diff", "--cached", "--find-renames", "--name-status", "-z", base], env);
    fields = diff.split("\0");
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
  const result: Change[] = [];
  let i = 0;
  while (i + 1 < fields.length) {
    const status = fields[i] ?? "";
    const path = fields[i + 1] ?? "";
    if (status.startsWith("R")) {
      result.push({ status: "renamed", from: path, to: fields[i + 2] ?? "" });
      i += 3;
      continue;
    }
    if (status === "A") result.push({ status: "added", to: path });
    else if (status === "D") result.push({ status: "deleted", from: path });
    else result.push({ status: "changed", from: path, to: path });
    i += 2;
  }
  return result;
}

function showHeader(key: string, value: string | undefined): string {
  return value === undefined ? "(none)" : "// " + key + ": " + value;
}

async function findings(base: string): Promise<string[]> {
  const all = await changes(base);
  const lines: string[] = [];
  for (const c of all) {
    if (c.status === "added") {
      if (isProtected(c.to)) lines.push("protected added " + c.to);
    } else if (c.status === "deleted") {
      if (isProtected(c.from)) lines.push("protected deleted " + c.from);
    } else if (c.status === "changed") {
      if (isProtected(c.to)) lines.push("protected changed " + c.to);
    } else if (isProtected(c.from) || isProtected(c.to)) {
      lines.push("protected renamed " + c.from + " -> " + c.to);
    }
  }
  const baseTests = new Set(
    (await git(["ls-tree", "-r", "--name-only", "-z", base, "--", ...TEST_DIRS])).split("\0").filter(isTest),
  );
  for (const c of all) {
    if (c.status === "added" || !baseTests.has(c.from)) continue;
    if (c.status === "deleted") {
      lines.push("test removed " + c.from);
      continue;
    }
    if (c.status === "renamed") lines.push("test renamed " + c.from + " -> " + c.to);
    const before = await git(["show", base + ":" + c.from]);
    const after = Deno.readTextFileSync(root + c.to);
    for (const key of HEADER_KEYS) {
      const b = header(before, key);
      const a = header(after, key);
      if (b !== a) {
        lines.push("test header " + c.from + " " + showHeader(key, b) + " -> " + showHeader(key, a));
      }
    }
  }
  return lines;
}

async function main(): Promise<void> {
  const i = Deno.args.indexOf("--base");
  const base = await resolveBase(i < 0 ? undefined : Deno.args[i + 1]);
  const lines = await findings(base);
  for (const line of lines) console.log(line);
  if (lines.length === 0) console.log("base " + base.slice(0, 12) + ": no change needs the owner's approval");
}

await main();
