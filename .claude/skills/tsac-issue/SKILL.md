---
name: tsac-issue
description: Write or rewrite a GitHub issue for a bug or a performance change in tsac, so that a reader who has not seen the work understands it, and post it only after its content is checked. Use whenever a bug, such as a finding of tsac-review, or a candidate of tsac-perf-propose is filed as an issue.
---

# Writing an issue for tsac

The owner reads each issue without the context in which it was found. The issue explains the problem with
concepts and the example program, not with the names that the source code uses. One issue covers one change. A
problem with another cause or another change gets its own issue, and the first issue links to it.

## Format

**Title.** One line of about 90 characters or fewer that a reader understands without the body, in general
words. For a bug, which part of tsac does what wrong, and in what kind of program. For a performance issue,
the change. No names from the example program and no type arguments such as `Box<Animal>`, because the body
shows them. No names that only tsac's source uses.

**Body of a bug issue.**

- No heading: what happens. The smallest program that shows the bug, Deno's output and tsac's output. When a
  commit caused the bug, name it and give the output of the compiler built from its parent.
- `### Background`: the mechanisms that the reader needs to follow the cause, and nothing else.
- `### Cause`: the mechanisms applied to the example, step by step. Which call or value, what the compiler
  concludes about it, and what code it generates.
- `### Approach`: the direction of the fix, why it removes the cause in every program that has the cause and
  not only in the example, why it changes no program without the bug, which existing parts it relies on, and
  its source (see the rules in `CLAUDE.md`). No implementation details.
- `### Related`: other issues and other places with the same cause, in one or two sentences.

**Body of a performance issue.**

- No heading: what is slow. The smallest program that shows the cost, and the generated C (`--emit-c`) that
  holds the cost.
- `### Background`: the mechanisms that the reader needs to follow why the code is slow, and nothing else.
- `### Approach`: the direction of the change, why it removes the cost, why it changes the behavior of no
  program and slows down no other program, and its source. No implementation details.
- `### Prototype`: what the prototype changed, how it was measured, and the results. A result that does not
  come from `deno task bench` is called an estimate.

## Writing rules

- Define each term before using it. Explain with concepts and with the classes, methods and values of the
  example. Point to code as `path:line`, and do not explain with identifiers from the source.
- Give each mechanism or rule with a concrete instance from the example, and say what each piece of code,
  output or number shows.
- Write the background, the cause and the approach as one chain of reasoning, in which each sentence follows
  from the sentences before it. State each step, and leave no step for the reader to supply.
- Each claim is checked by running a program or reading the code. Do not write that something is not
  confirmed. Confirm it, or leave it out.
- Write in English (`CLAUDE.md`).

## Steps

1. **Reproduce and reduce.** Shrink the program while it still shows the bug or the cost, and remove each
   declaration that it does not need. Run it with Deno and with tsac:
   `deno run -A src/main.ts p.ts -o out/issue/p && out/issue/p`. For a bug that a commit caused, also run it
   with the compiler of the parent commit, built in a `git worktree` under `out/`. For a performance issue,
   the prototype and its measurements come from `tsac-perf-propose`.
2. **Find the cause** of the bug or the cost in the source, and check each step of it in the generated C
   (`--emit-c`).
3. **Draft** the issue in `out/issue/<name>.md`, with the title on the first line. The first draft needs
   correct content. Its wording is polished in step 5.
4. **Check the content.** Give each subagent only the path of the draft, and the path of the prototype where
   the subagent takes one. Do not pass your own reasoning.
   1. Start `tsac-scope-checker`. Split the draft into one draft per change that it reports, and link them.
   2. Start `tsac-fact-checker` and `tsac-approach-checker` in parallel. Fix each claim that the fact checker
      refutes or cannot verify, each missing reason, and each counterexample. Run a checker again only on the
      parts that the fixes changed.
   3. For a performance issue, start `tsac-issue-worth`. When it answers "do not file", stop, and report the
      draft and its reasons.
5. **Polish the wording.** Start `tsac-doc-reader`, `tsac-sentence-checker`, `tsac-cutter` and
   `tsac-style-checker` in parallel, each with only the path of the draft. Fix each place that they report.
   When a fix changes a claim, check that claim with `tsac-fact-checker` again.
6. **Post** with `gh issue create --title ... --body-file ...`, or `gh issue edit` for an existing issue.
   Fetch the posted body with `gh issue view --json body` and compare it with the draft.
