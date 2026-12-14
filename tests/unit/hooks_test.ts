import { assertEquals } from "@std/assert";

const root = new URL("../..", import.meta.url).pathname;

// Runs a hook with the given input and returns its permission decision, or "" when it makes none
async function decision(hook: string, input: unknown): Promise<string> {
  const p = new Deno.Command("deno", {
    args: [
      "run",
      "--allow-read",
      "--allow-run=git",
      "--allow-write",
      "--allow-env",
      root + ".claude/hooks/" + hook,
    ],
    stdin: "piped",
    stdout: "piped",
  }).spawn();
  const w = p.stdin.getWriter();
  await w.write(new TextEncoder().encode(JSON.stringify(input)));
  await w.close();
  const out = new TextDecoder().decode((await p.output()).stdout).trim();
  if (out === "") return "";
  const json = JSON.parse(out);
  return json.hookSpecificOutput?.permissionDecision ?? json.decision ?? "";
}

function bash(command: string): unknown {
  return { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } };
}

function edit(tool: string, toolInput: Record<string, unknown>): unknown {
  return { hook_event_name: "PreToolUse", tool_name: tool, tool_input: toolInput };
}

Deno.test("guard denies force pushes, pushes to main, hard resets and merges", async () => {
  assertEquals(await decision("guard.ts", bash("git push --force origin x")), "deny");
  assertEquals(await decision("guard.ts", bash("git push -f origin x")), "deny");
  assertEquals(await decision("guard.ts", bash("git push --force-with-lease origin x")), "deny");
  assertEquals(await decision("guard.ts", bash("git push origin +x")), "deny");
  assertEquals(await decision("guard.ts", bash("git push origin main")), "deny");
  assertEquals(await decision("guard.ts", bash("git push origin HEAD:main")), "deny");
  assertEquals(await decision("guard.ts", bash("git reset --hard origin/main")), "deny");
  assertEquals(await decision("guard.ts", bash("gh api -X PUT repos/o/r/pulls/3/merge")), "deny");
  assertEquals(await decision("guard.ts", bash("git -C . push origin main")), "deny");
});

Deno.test("guard allows ordinary commands", async () => {
  assertEquals(await decision("guard.ts", bash("git push -u origin claude/feature-main")), "");
  assertEquals(await decision("guard.ts", bash("deno task gate")), "");
  assertEquals(await decision("guard.ts", bash("cat tests/runner.ts")), "");
  assertEquals(await decision("guard.ts", bash("git reset --soft HEAD~1")), "");
  assertEquals(await decision("guard.ts", bash("git push origin main-perf")), "");
  assertEquals(await decision("guard.ts", bash("grep x tests/runner.ts 2>/dev/null")), "");
  assertEquals(await decision("guard.ts", bash("deno task test 2>&1 | grep tests/runner.ts")), "");
});

Deno.test("guard leaves changes to protected files and tests to the review", async () => {
  assertEquals(await decision("guard.ts", bash("sed -i s/a/b/ benchmarks/bench.ts")), "");
  assertEquals(await decision("guard.ts", bash("rm tests/run/arrays.ts")), "");
  assertEquals(await decision("guard.ts", bash("sed -n 1,40p tests/runner.ts && git checkout -b x")), "");
  assertEquals(await decision("guard.ts", edit("Write", { file_path: root + "tests/runner.ts" })), "");
});

Deno.test("the Stop hook does not block twice in a row", async () => {
  assertEquals(await decision("stop.ts", { hook_event_name: "Stop", stop_hook_active: true }), "");
});
