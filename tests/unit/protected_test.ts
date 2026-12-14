import { assertEquals } from "@std/assert";
import { root, run } from "../common.ts";

const BASE: Record<string, string> = {
  "deno.json": "{}\n",
  "src/main.ts": "main();\n",
  "benchmarks/awfy/harness.ts": "harness();\n",
  "tests/run/a.ts": "// exit: 3\nconsole.log(1);\n",
  "tests/reject/r.ts": "// error: cannot assign\nlet x = 1;\n",
  "tests/reject/m/main.ts": "// error: not exported\nimport { f } from './helper.ts';\n",
  "tests/reject/m/helper.ts": "function f() {}\n",
};

async function git(dir: string, args: string[]): Promise<void> {
  const r = await run("git", [
    "-c",
    "user.name=t",
    "-c",
    "user.email=t@t",
    "-c",
    "commit.gpgsign=false",
    ...args,
  ], dir);
  if (r.code !== 0) throw new Error("git " + args.join(" ") + " failed:\n" + r.stderr);
}

function write(dir: string, path: string, text: string): void {
  Deno.mkdirSync(dir + path.slice(0, path.lastIndexOf("/") + 1), { recursive: true });
  Deno.writeTextFileSync(dir + path, text);
}

// Commits BASE and a copy of the script in a new repository, applies edit to its working tree and returns
// the lines that tests/protected.ts prints for the commit.
async function protectedLines(edit: (dir: string) => void): Promise<string[]> {
  const dir = Deno.makeTempDirSync() + "/";
  try {
    for (const f of ["tests/protected.ts", "tests/common.ts"]) write(dir, f, Deno.readTextFileSync(root + f));
    for (const [path, text] of Object.entries(BASE)) write(dir, path, text);
    await git(dir, ["init", "-q"]);
    await git(dir, ["add", "-A"]);
    await git(dir, ["commit", "-q", "-m", "base"]);
    edit(dir);
    const r = await run("deno", ["run", "-A", "tests/protected.ts", "--base", "HEAD"], dir);
    assertEquals(r.code, 0, r.stderr);
    return r.stdout.trimEnd().split("\n");
  } finally {
    Deno.removeSync(dir, { recursive: true });
  }
}

const NONE = /^base [0-9a-f]{12}: no change needs the owner's approval$/;

function assertNone(lines: string[]): void {
  assertEquals(lines.length, 1, lines.join("\n"));
  assertEquals(NONE.test(lines[0] ?? ""), true, lines.join("\n"));
}

Deno.test("changed, added and deleted protected files are listed, untracked ones included", async () => {
  assertEquals(
    await protectedLines((dir) => {
      write(dir, "deno.json", '{ "tasks": {} }\n');
      write(dir, "benchmarks/awfy/new.ts", "new();\n");
      Deno.removeSync(dir + "benchmarks/awfy/harness.ts");
    }),
    [
      "protected deleted benchmarks/awfy/harness.ts",
      "protected added benchmarks/awfy/new.ts",
      "protected changed deno.json",
    ],
  );
});

Deno.test("changes to unprotected files and new tests are not listed", async () => {
  assertNone(
    await protectedLines((dir) => {
      write(dir, "src/main.ts", "main(1);\n");
      write(dir, "src/new.ts", "f();\n");
      write(dir, "tests/run/b.ts", "// exit: 1\n");
    }),
  );
});

Deno.test("a removed test is listed", async () => {
  assertEquals(
    await protectedLines((dir) => Deno.removeSync(dir + "tests/run/a.ts")),
    ["test removed tests/run/a.ts"],
  );
});

Deno.test("an added, removed or changed header of a test is listed", async () => {
  assertEquals(
    await protectedLines((dir) => {
      write(dir, "tests/run/a.ts", "console.log(1);\n");
      write(dir, "tests/reject/r.ts", "// error: cannot reassign\n// exit: 1\nlet x = 1;\n");
    }),
    [
      "test header tests/reject/r.ts // error: cannot assign -> // error: cannot reassign",
      "test header tests/reject/r.ts (none) -> // exit: 1",
      "test header tests/run/a.ts // exit: 3 -> (none)",
    ],
  );
});

Deno.test("a test renamed in its directory is listed with its new path", async () => {
  assertEquals(
    await protectedLines((dir) => Deno.renameSync(dir + "tests/run/a.ts", dir + "tests/run/b.ts")),
    ["test renamed tests/run/a.ts -> tests/run/b.ts"],
  );
});

Deno.test("a change to the body of a test that keeps its headers is not listed", async () => {
  assertNone(
    await protectedLines((dir) => {
      write(dir, "tests/run/a.ts", "//   exit:3 is not a header\n// exit:  3  \nconsole.log(2);\n");
      write(dir, "tests/reject/r.ts", "// error: cannot assign\nlet x = 2;\n");
    }),
  );
});

Deno.test("a test of several modules has its headers in main.ts", async () => {
  assertEquals(
    await protectedLines((dir) => {
      write(dir, "tests/reject/m/helper.ts", "// error: not a header of the test\n");
      write(dir, "tests/reject/m/main.ts", "// error: is not exported\nimport { f } from './helper.ts';\n");
    }),
    ["test header tests/reject/m/main.ts // error: not exported -> // error: is not exported"],
  );
  assertEquals(
    await protectedLines((dir) => Deno.removeSync(dir + "tests/reject/m", { recursive: true })),
    ["test removed tests/reject/m/main.ts"],
  );
});
