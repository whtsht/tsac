// Helpers shared by the end-to-end test runner and the self-hosting test.

export const root = new URL("..", import.meta.url).pathname;

export interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
}

export async function run(
  cmd: string,
  args: string[],
  cwd: string = root,
  env: Record<string, string> = {},
): Promise<Outcome> {
  const out = await new Deno.Command(cmd, { args: args, cwd: cwd, env: { NO_COLOR: "1", ...env } }).output();
  const dec = new TextDecoder();
  return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr) };
}

// Resolves rev, or the merge base of HEAD and origin/main without one, to a commit hash.
export async function resolveBase(rev: string | undefined): Promise<string> {
  const r = rev === undefined
    ? await run("git", ["merge-base", "HEAD", "origin/main"])
    : await run("git", ["rev-parse", "--verify", rev + "^{commit}"]);
  if (r.code !== 0) throw new Error("cannot resolve the base revision:\n" + r.stderr);
  return r.stdout.trim();
}

// Checks out commit in a git worktree under out/base/ and returns its root, ending with "/". An existing
// worktree of the commit is reused.
export async function checkoutBase(commit: string): Promise<string> {
  const dir = root + "out/base/" + commit + "/";
  try {
    Deno.statSync(dir + "src/main.ts");
    return dir;
  } catch {
    // Not checked out yet
  }
  const r = await run("git", ["worktree", "add", "--detach", "--force", dir, commit]);
  if (r.code !== 0) throw new Error("git worktree add failed:\n" + r.stderr);
  return dir;
}

// The path in dir of the output for the test file
export function outputPath(dir: string, file: string): string {
  return dir + file.replace(/\//g, "_").replace(/\.ts$/, "");
}

export const TEST_DIRS = ["tests/run", "tests/throw", "tests/cast", "tests/reject"];

export function header(src: string, key: string): string | undefined {
  for (const line of src.split("\n")) {
    const prefix = "// " + key + ":";
    if (line.startsWith(prefix)) return line.slice(prefix.length).trim();
  }
  return undefined;
}

export function listTests(dir: string): string[] {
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

// Runs the jobs with at most `workers` of them at a time. The results are in the order of the jobs.
export async function runJobs<T>(jobs: (() => Promise<T>)[], workers: number): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const running: Promise<void>[] = [];
  for (let w = 0; w < workers; w++) {
    running.push((async () => {
      while (next < jobs.length) {
        const i = next;
        next += 1;
        const job = jobs[i];
        if (job !== undefined) results[i] = await job();
      }
    })());
  }
  await Promise.all(running);
  return results;
}
