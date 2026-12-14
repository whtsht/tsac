---
name: propose
description: Investigate an idea issue of tsac, decide whether it is worth doing, and rewrite it into an issue that a reader who has not seen the work understands. Give it the number of an issue with the `idea` label.
---

# Proposing an idea

An idea is a GitHub issue with the `idea` label that records a problem or a change noticed during other work.
This skill takes one idea issue as its only input and rewrites that issue in place.

The domain of an idea is one of these.

- bug: a compiled program behaves differently from Deno, the compiler crashes, the compiler rejects or accepts
  a program wrongly, or a feature is missing.
- perf: the generated C is slower than it needs to be.

## Steps

Run the agents one at a time, in this order. Give each agent only the number and the paths that the step
names, not your own reasoning.

1. **Claim.** Read the idea with `gh issue view <n> --comments`. When it has a comment `Working on this.`,
   stop. Otherwise post `Working on this.` with `gh issue comment <n>`, keep the URL that it prints, and
   choose the domain of the idea.
2. **Survey.** Start `survey-bug` or `survey-perf` with the issue number and the path of the draft,
   `out/issue/<n>.md`.
3. **Judge.** Start `judge-worth` with the path of the draft. This step runs once, and a later return to step
   2 does not repeat it.
   - When it answers "do", go on.
   - When it answers "do not", post its reasons with `gh issue comment <n>`, close the issue with
     `gh issue close <n>`, and stop.
   - When it answers "ask the owner", post its question with `gh issue comment <n>`, mentioning `@whtsht`, and
     stop. When the owner answers, run this skill again, and follow the answer at this step.
4. **Verify the facts.** Start `verify-facts` with the path of the draft and, for perf, the path of the
   prototype. When it reports a claim as refuted or unverifiable, start the survey agent again with the issue
   number, the path of the draft and the report, and then repeat this step.
5. **Narrow the scope.** Start `narrow-scope` with the path of the draft. When it reports anything, start the
   survey agent again with the issue number, the path of the draft and the report, and go back to step 4. When
   it reports something for the fifth time, post its last report with `gh issue comment <n>`, close the issue,
   and stop. When it reports nothing, the content of the draft is final. No later step goes back to step 2 or
   changes a claim.
6. **Write the issue.** Rewrite the draft by the Format and the Writing rules below, without changing any
   claim.
7. **Proofread** the draft with the `proofread` skill.
8. **Post** with `gh issue edit <n> --title ... --body-file ... --remove-label idea`. Fetch the posted body
   with `gh issue view <n> --json body` and compare it with the draft.

Whenever this skill ends, at a stop or after step 8, delete the comment `Working on this.` that step 1 posted,
with `gh api -X DELETE repos/whtsht/tsac/issues/comments/<id>`.

Post as a new idea each problem or change that you or an agent notices outside this issue, and each part that
`narrow-scope` assigns to another problem, with `gh issue create --label idea --title ... --body ...`. The
body says what was noticed and where it shows, with a program and its output or a `path:line`.

## Format

**Title.** One line of about 90 characters or fewer that a reader understands without the body, in general
words. For a bug, which part of tsac does what wrong, and in what kind of program. For perf, the change. No
names from the example program and no type arguments such as `Box<Animal>`, because the body shows them. No
names that only tsac's source uses.

**Body of a bug issue.**

- No heading: what happens. The smallest program that shows the bug, Deno's output and tsac's output. When a
  commit caused the bug, name it and give the output of the compiler built from its parent.
- `### Background`: the mechanisms that the reader needs to follow the cause, and nothing else.
- `### Cause`: the mechanisms applied to the example, step by step. Which call or value, what the compiler
  concludes about it, and what code it generates.
- `### Approach`: the direction of the fix, why it removes the cause in every program that has the cause and
  not only in the example, and which existing parts it relies on. No implementation details.
- `### Related`: other issues and other places with the same cause, in one or two sentences.

**Body of a perf issue.**

- No heading: what is slow. The smallest program that shows the cost, and the generated C (`--emit-c`) that
  holds the cost.
- `### Background`: the mechanisms that the reader needs to follow why the code is slow, and nothing else.
- `### Approach`: the direction of the change, why it removes the cost, and its source. No implementation
  details.
- `### Prototype`: what the prototype changed, how it was measured, and the results. A result that does not
  come from `deno task bench` is called an estimate.

## Writing rules

- Define each term before using it. Explain with concepts and with the classes, methods and values of the
  example. Point to code as `path:line`, and do not explain with identifiers from the source.
- Give each mechanism or rule with a concrete instance from the example, and say what each piece of code,
  output or number shows.
- Write the background, the cause and the approach as one chain of reasoning, in which each sentence follows
  from the sentences before it. State each step, and leave no step for the reader to supply.
- Write in English.
