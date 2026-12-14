// Changes that need the owner's approval.
//
// Compares the base revision (the merge base of HEAD and origin/main unless --base names one) with the
// working tree, uncommitted and untracked files included, and prints one line for each change that needs
// the owner's approval:
//   protected <added|changed|deleted|renamed> <path>   a file under PROTECTED
//   test removed <test>                                 an e2e test of the base is missing
//   test renamed <test> -> <path>                       an e2e test of the base has moved
//   test header <test> <base header> -> <header>        its `// error:` or `// exit:` header differs
// An e2e test is a file tests/{run,throw,cast,reject}/*.ts or the main.ts of a subdirectory of these
// directories, as in tests/runner.ts. A change that this script does not print needs no approval.
// Always exits with 0.
//
// usage: deno run -A tests/protected.ts [--base <rev>]

import { resolveBase, root, run } from "./common.ts";

// A path that ends with "/" protects every file under it.
const PROTECTED = [
  "benchmarks/awfy/",
  "benchmarks/bench.ts",
  "tests/common.ts",
  "tests/runner.ts",
  "tests/selfhost.ts",
  "tests/cdiff.ts",
  "tests/protected.ts",
  "deno.json",
];

const TEST_DIRS = ["tests/run", "tests/throw", "tests/cast", "tests/reject"];

const HEADER_KEYS = ["error", "exit"];

// A file of the diff from the base to the working tree: `from` is its path at the base and `to` its path in
// the working tree. An added file has no `from`, a deleted file has no `to`.
interface Change {
  status: "added" | "changed" | "deleted" | "renamed";
  from?: string;
  to?: string;
}

async function git(args: string[]): Promise<string> {
  const r = await run("git", args);
  if (r.code !== 0) throw new Error("git " + args.join(" ") + " failed:\n" + r.stderr);
  return r.stdout;
}

function isProtected(path: string): boolean {
  return PROTECTED.some((p) => p.endsWith("/") ? path.startsWith(p) : path === p);
}

function isTest(path: string): boolean {
  return TEST_DIRS.some((d) => {
    if (!path.startsWith(d + "/")) return false;
    const rest = path.slice(d.length + 1).split("/");
    return rest.length === 1 ? path.endsWith(".ts") : rest.length === 2 && rest[1] === "main.ts";
  });
}

// The same parser as `header` in tests/runner.ts
function header(src: string, key: string): string | undefined {
  for (const line of src.split("\n")) {
    const prefix = "// " + key + ":";
    if (line.startsWith(prefix)) return line.slice(prefix.length).trim();
  }
  return undefined;
}

// The diff is taken in a temporary copy of the index to which `git add -A` adds the working tree, so
// that untracked files and renames to them are found while the real index stays unchanged. The two git
// processes inherit GIT_INDEX_FILE from this process.
async function changes(base: string): Promise<Change[]> {
  const real = (await git(["rev-parse", "--path-format=absolute", "--git-path", "index"])).trim();
  const dir = Deno.makeTempDirSync();
  let fields: string[];
  try {
    try {
      Deno.copyFileSync(real, dir + "/index");
    } catch {
      // A repository without commits has no index
    }
    Deno.env.set("GIT_INDEX_FILE", dir + "/index");
    await git(["add", "-A"]);
    fields = (await git(["diff", "--cached", "--find-renames", "--name-status", "-z", base])).split("\0");
  } finally {
    Deno.env.delete("GIT_INDEX_FILE");
    Deno.removeSync(dir, { recursive: true });
  }
  const result: Change[] = [];
  let i = 0;
  while (i + 1 < fields.length) {
    const status = fields[i] ?? "";
    const path = fields[i + 1] ?? "";
    if (status.startsWith("R")) {
      result.push({ status: "renamed", from: path, to: fields[i + 2] });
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
    if (![c.from, c.to].some((p) => p !== undefined && isProtected(p))) continue;
    const path = c.status === "renamed" ? c.from + " -> " + c.to : c.to ?? c.from;
    lines.push("protected " + c.status + " " + path);
  }
  const baseTests = new Set(
    (await git(["ls-tree", "-r", "--name-only", "-z", base, "--", ...TEST_DIRS])).split("\0").filter(isTest),
  );
  for (const c of all) {
    if (c.from === undefined || !baseTests.has(c.from)) continue;
    if (c.to === undefined) {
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
