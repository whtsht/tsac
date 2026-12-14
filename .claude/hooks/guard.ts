// PreToolUse hook. Denies git and GitHub operations that rewrite shared history or merge. It reads commands
// with patterns, so it is a second line of defence: a command can reach main in ways that it does not
// recognize, and branch protection on GitHub is the control that holds for main.

const DENIED: [RegExp, string][] = [
  [/\bgit(\s+-C\s+\S+)?\s+push\b[^;&|]*(\s--force\b|\s--force-with-lease\b|\s-f\b|\s\+)/, "force push"],
  [/\bgit(\s+-C\s+\S+)?\s+push\b[^;&|]*\s(\S+:)?(refs\/heads\/)?main(?=\s|$|[;&|])/, "push to main"],
  [/\bgit\s+reset\s+[^;&|]*--hard\b/, "git reset --hard"],
  [/\bgh\s+pr\s+merge\b|\bpulls\/\d+\/merge\b/, "merging a pull request"],
];

async function currentBranch(cwd: string): Promise<string> {
  const r = await new Deno.Command("git", { args: ["rev-parse", "--abbrev-ref", "HEAD"], cwd }).output();
  return new TextDecoder().decode(r.stdout).trim();
}

async function checkBash(command: string, cwd: string): Promise<string | undefined> {
  for (const [re, what] of DENIED) if (re.test(command)) return what + " is not allowed";
  if (/\bgit(\s+-C\s+\S+)?\s+push\b/.test(command) && (await currentBranch(cwd)) === "main") {
    return "push from main is not allowed";
  }
  return undefined;
}

const input = JSON.parse(await new Response(Deno.stdin.readable).text());
const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
const deny = input.tool_name === "Bash"
  ? await checkBash(String(toolInput.command ?? ""), String(input.cwd ?? "."))
  : undefined;
if (deny !== undefined) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: deny,
    },
  }));
}
