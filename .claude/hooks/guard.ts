// PreToolUse hook. Asks the owner before files that the rules in CLAUDE.md protect are changed, and denies
// git and GitHub operations that rewrite shared history or merge. It reads commands with patterns, so it
// is a second line of defence: a command can reach a protected file or main in ways that it does not
// recognize, and branch protection on GitHub is the control that holds for main.

import { root } from "./tree.ts";

const PROTECTED = [
  /^benchmarks\/awfy\//,
  /^benchmarks\/bench\.ts$/,
  /^tests\/(common|runner|selfhost|cdiff)\.ts$/,
  /^\.claude\/(hooks\/|settings\.json$|settings\.local\.json$)/,
  /^deno\.json$/,
  /^tests\/unit\/hooks_test\.ts$/,
];
// How a Bash command names the protected paths
const PROTECTED_NAMES = [
  "awfy",
  "benchmarks/bench.ts",
  "tests/common.ts",
  "tests/runner.ts",
  "tests/selfhost.ts",
  "tests/cdiff.ts",
  ".claude/hooks",
  "settings.json",
  "settings.local.json",
  "deno.json",
  "hooks_test.ts",
];
const TEST = /^tests\/(run|throw|cast|reject)\/.+\.ts$/;

const DENIED: [RegExp, string][] = [
  [/\bgit(\s+-C\s+\S+)?\s+push\b[^;&|]*(\s--force\b|\s--force-with-lease\b|\s-f\b|\s\+)/, "force push"],
  [/\bgit(\s+-C\s+\S+)?\s+push\b[^;&|]*\s(\S+:)?(refs\/heads\/)?main(?=\s|$|[;&|])/, "push to main"],
  [/\bgit\s+reset\s+[^;&|]*--hard\b/, "git reset --hard"],
  [/\bgh\s+pr\s+merge\b|\bpulls\/\d+\/merge\b/, "merging a pull request"],
];

// The path relative to the repository root, with "." and ".." segments resolved
function relative(path: string): string {
  const abs = new URL("file://" + (path.startsWith("/") ? path : root + path)).pathname;
  return abs.startsWith(root) ? abs.slice(root.length) : abs;
}

function headers(src: string): string {
  return src.split("\n").filter((l) => /^\/\/ (error|exit):/.test(l)).join("\n");
}

function readIfExists(path: string): string | undefined {
  try {
    return Deno.readTextFileSync(path);
  } catch {
    return undefined;
  }
}

// The reason to ask before the edit, or undefined
function checkEdit(tool: string, input: Record<string, unknown>): string | undefined {
  const file = relative(String(input.file_path ?? input.notebook_path ?? ""));
  if (PROTECTED.some((p) => p.test(file))) return file + " is protected by CLAUDE.md";
  if (!TEST.test(file)) return undefined;
  const old = readIfExists(root + file);
  if (old === undefined) return undefined;
  let next = old;
  if (tool === "Write") next = String(input.content ?? "");
  const edits = tool === "MultiEdit" ? input.edits as Record<string, unknown>[] : [input];
  if (tool === "Edit" || tool === "MultiEdit") {
    for (const e of edits) next = next.replace(String(e.old_string ?? ""), () => String(e.new_string ?? ""));
  }
  return headers(old) === headers(next)
    ? undefined
    : "this changes the expected result of the existing test " + file;
}

async function currentBranch(cwd: string): Promise<string> {
  const r = await new Deno.Command("git", { args: ["rev-parse", "--abbrev-ref", "HEAD"], cwd }).output();
  return new TextDecoder().decode(r.stdout).trim();
}

async function checkBash(command: string, cwd: string): Promise<{ deny?: string; ask?: string }> {
  for (const [re, what] of DENIED) if (re.test(command)) return { deny: what + " is not allowed" };
  if (/\bgit(\s+-C\s+\S+)?\s+push\b/.test(command) && (await currentBranch(cwd)) === "main") {
    return { deny: "push from main is not allowed" };
  }
  // Redirections that write no file of the repository
  const stripped = command.replace(/\d*>&\d+/g, "").replace(/\d*>>?\s*\/dev\/null\b/g, "");
  const writes = /\bsed\s+-i|>|\btee\b|\brm\b|\bmv\b|\bcp\b|\bgit\s+(rm|checkout|restore)\b/.test(stripped);
  if (!writes) return {};
  const hit = PROTECTED_NAMES.find((p) => stripped.includes(p));
  if (hit !== undefined) return { ask: "the command may change " + hit + ", which CLAUDE.md protects" };
  if (/\b(rm|git\s+rm)\b[^;&|]*tests\/(run|throw|cast|reject)\//.test(stripped)) {
    return { ask: "the command removes an existing test" };
  }
  return {};
}

const input = JSON.parse(await new Response(Deno.stdin.readable).text());
const tool = String(input.tool_name);
const toolInput = (input.tool_input ?? {}) as Record<string, unknown>;
let decision: { deny?: string; ask?: string } = {};
if (tool === "Bash") decision = await checkBash(String(toolInput.command ?? ""), String(input.cwd ?? root));
else if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(tool)) {
  const ask = checkEdit(tool, toolInput);
  if (ask !== undefined) decision = { ask };
}
if (decision.deny !== undefined || decision.ask !== undefined) {
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision.deny !== undefined ? "deny" : "ask",
      permissionDecisionReason: decision.deny ?? (decision.ask + ". Only the owner can approve this change."),
    },
  }));
}
