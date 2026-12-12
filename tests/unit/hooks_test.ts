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

Deno.test("the Stop hook does not block twice in a row", async () => {
  assertEquals(await decision("stop.ts", { hook_event_name: "Stop", stop_hook_active: true }), "");
});
