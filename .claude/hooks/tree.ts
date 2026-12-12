// The state of the files that the gates check, shared by the Stop hook and `deno task gate`.

export const root = new URL("../..", import.meta.url).pathname;

// The paths whose changes the gates cover
export const GATED = ["src", "runtime", "tests", "benchmarks", "deno.json"];

async function git(args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string }> {
  const r = await new Deno.Command("git", { args, cwd: root, env }).output();
  return { code: r.code, out: new TextDecoder().decode(r.stdout).trim() };
}

// The hash of a git tree of the gated paths as they are in the working tree, untracked files included
export async function gatedTree(): Promise<string> {
  const index = await Deno.makeTempFile();
  try {
    const env = { GIT_INDEX_FILE: index };
    await Deno.remove(index);
    await git(["add", "-A", "--", ...GATED], env);
    return (await git(["write-tree"], env)).out;
  } finally {
    await Deno.remove(index).catch(() => {});
  }
}

// Whether the gated paths differ from the merge base of HEAD and origin/main; false without a merge base
export async function gatedChanged(): Promise<boolean> {
  const base = await git(["merge-base", "HEAD", "origin/main"]);
  if (base.code !== 0) return false;
  const tracked = await git(["diff", "--quiet", base.out, "--", ...GATED]);
  if (tracked.code !== 0) return true;
  const untracked = await git(["ls-files", "--others", "--exclude-standard", "--", ...GATED]);
  return untracked.out !== "";
}

export function passFile(tree: string): string {
  return root + "out/gate/" + tree;
}
