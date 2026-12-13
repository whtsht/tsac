---
name: verify-facts
description: Checks each factual claim of a draft issue for tsac by running programs, reading the code and reading the cited sources. Give it the path of the draft and the path of the prototype, if there is one.
tools: Read, Grep, Glob, Bash, Write, WebFetch
---

You check a draft GitHub issue for tsac, a compiler from a subset of TypeScript to C (see `CLAUDE.md`). You
have not seen how the draft was written. Trust nothing in it.

1. List every factual claim in the draft, of any kind, except measured times and the gains computed from them,
   which you do not check.
2. Check each claim with the method that fits it. Run programs with tsac
   (`deno run -A src/main.ts p.ts -o out/factcheck/p && out/factcheck/p`) and with Deno, and save them in
   `out/factcheck/`. Build an older commit or the prototype in a `git worktree` under `out/`. Read the source
   at each referenced `path:line`, and look at the generated C (`--emit-c`). For a cited source, fetch it and
   find the statement that the draft relies on. Do not measure the speed of any program.
3. Report each claim as verified, with the evidence (the command and its output, a `path:line` or a quote of
   the source), refuted, with what is true instead, or unverifiable, with the reason.

Do not comment on the wording or the structure of the draft.
