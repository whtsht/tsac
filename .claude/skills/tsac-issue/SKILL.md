---
name: tsac-issue
description: Write or rewrite a GitHub issue for a bug in tsac, so that a reader who has not seen the work understands what goes wrong, why, and how to fix it. Use whenever a bug, such as a finding of tsac-review, is filed as an issue.
---

# Writing an issue for a bug in tsac

The owner reads each issue without the context in which the bug was found. The issue explains the bug with
concepts and the example program, not with the names that the source code uses.

## Format

**Title.** One line of about 90 characters or fewer that a reader understands without the body: which part of
tsac does what wrong, and in what kind of program, in general words. No names from the example program and no
type arguments such as `Box<Animal>`; the body shows them. No names that only tsac's source uses.

**Body.**

- No heading: what happens. The smallest program that shows the bug, Deno's output and tsac's output. When a
  commit caused the bug, name it and give the output of the compiler built from its parent.
- `### Background`: the mechanisms that the reader needs to follow the cause, and nothing else.
- `### Cause`: the mechanisms applied to the example, step by step: which call or value, what the compiler
  concludes about it, and what code it generates. It does not repeat the background.
- `### Fix`: the direction of the fix, why it is right and not only a patch for the example, which existing
  parts it relies on, and its source (see the rules in `CLAUDE.md`). No implementation details, no lists of
  what was checked, no minor advantages or concerns.
- `### Related`: other issues and other places with the same cause, in one or two sentences.

One issue covers one bug. A bug that has another cause, such as one found while checking the fix, gets its own
issue, written with this skill, and the first issue links to it.

## Writing rules

- Define each term before using it. Explain with concepts and with the classes, methods and values of the
  example. Point to code as `path:line`, and do not explain with identifiers from the source.
- Repeat the noun instead of a pronoun or "this" whose referent is not the only possible one.
- Do not pack several concepts into one noun phrase, such as "covariant generic receiver". Name the actions
  and states literally, without metaphors.
- Each sentence states who does what to what.
- Write the background, the cause and the fix as one chain of reasoning: each sentence follows from the
  sentences before it, as in "A, so B; B, so C; therefore C holds when A does". State each step, and leave no
  step for the reader to supply.
- Each claim is checked by running a program or reading the code. Do not write that something is not
  confirmed: confirm it, or leave it out.
- Write in English (`CLAUDE.md`).

## Steps

1. **Reproduce and reduce.** Shrink the program while it still shows the bug, and remove each declaration that
   the bug does not need. Run it with tsac (`deno run -A src/main.ts p.ts -o out/issue/p && out/issue/p`) and
   with Deno. For a bug that a commit caused, also run it with the compiler of the parent commit, built in a
   `git worktree` under `out/`.
2. **Find the cause** in the source, and check each step of it in the generated C (`--emit-c`).
3. **Draft** the issue in `out/issue/<name>.md`, with the title on the first line.
4. **Review.** Start the `tsac-issue-reader` and `tsac-fact-checker` subagents in parallel, each with only the
   path of the draft. Do not pass your own reasoning. Fix each place that the reader cannot follow and each
   claim that the fact checker refutes or cannot verify. Compare the reader's summary of the bug with what you
   meant; a difference is a place to fix. Run each subagent once. Run the fact checker again only when the
   fixes add factual claims, on those claims.
5. **Post** with `gh issue create --title ... --body-file ...`, or `gh issue edit` for an existing issue.
   Fetch the posted body with `gh issue view --json body` and compare it with the draft.
