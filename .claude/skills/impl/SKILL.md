---
name: impl
description: Implement an issue of tsac, review the code, and open a pull request for it. Give it the issue number.
---

# Implementing an issue

The domain of the issue is bug, for a bug or a missing feature, or perf, for the speed of the generated code,
as in the `propose` skill.

## Steps

1. **Claim.** Read the issue with `gh issue view <n> --comments`, and in the same way each issue that its body
   says must be fixed together with it. When any of them has a comment `Working on this.`, stop. Otherwise
   post `Working on this.` on each of them with `gh issue comment`, and keep the URL that it prints. Fix all
   of them in this pull request.
2. **Branch.** Create a branch from `main`.
3. **Implement** by the section of the domain below.
4. **Review the code** by the Code review section below.
5. **Write the description** of the pull request in `out/pr/<n>.md`, by the Pull request section below.
6. **Proofread** the description with the `proofread` skill.
7. **Open the pull request** to `main` with `gh pr create --title ... --body-file ...`. Fetch the posted body
   with `gh pr view --json body` and compare it with the description.

When a regression that the change causes can be fixed only with the fix of another issue, claim that issue as
in step 1 and fix it in this pull request too. When it already has a comment `Working on this.`, stop.

When you stop without opening a pull request, delete each comment `Working on this.` that you posted, with
`gh api -X DELETE repos/whtsht/tsac/issues/comments/<id>`. Then leave the issue open, or close it with a
comment that says why.

Post as a new idea each problem or change that you or an agent notices outside this issue, with
`gh issue create --label idea --title ... --body ...`. The body says what was noticed and where it shows, with
a program and its output or a `path:line`.

## Bug

Every line of the fix traces to a reproduced failure.

1. **Reproduce.** Compile the program of the issue (`deno run -A src/main.ts bug.ts -o out/bug`), run it, and
   run it with `deno run -A bug.ts`. Record both outputs and exit codes. When tsac already prints Deno's
   output and exit code, post both on the issue, close it, and stop.
2. **Failing test first.** Add the program as a test in `tests/run`, `tests/throw`, `tests/cast` or
   `tests/reject` (see the header of `tests/runner.ts` for which). Confirm that it fails, and commit it alone
   before the fix.
3. **Root cause.** Find the first stage that goes wrong: parser, checker, TIR, optimizer or emitter output, or
   runtime. Compare the generated C (`--emit-c`) with what the program needs. Fix it there, not where the
   symptom shows. A guard that hides the symptom is not a fix.
4. **Fix** with the smallest change. Then `deno task gate`; the new test passes and no other test fails.
5. **Reach.** `deno task cdiff` lists which programs the fix changes. Check that each listed change is
   explained by the fix.

## Perf

One change, one measurement, then keep or revert. Never claim a gain from reading code.

1. **Target.** Take the benchmark or the kind of program to speed up, and the technique and its source, from
   the issue.
2. **Locate the cost.** Compile the benchmark (`deno task bench` leaves binaries in `out/bench/`, or compile
   `benchmarks/awfy/harness.ts` yourself) and find the hot functions with
   `valgrind --tool=callgrind <binary> <Benchmark> 1 <inner>` and `callgrind_annotate`. Read their C with
   `--emit-c`. Use callgrind only to find where time goes, never to measure a gain.
3. **Hypothesis.** Write one sentence: which mechanism, in which generated C function, costs what, and how the
   technique removes it.
4. **Implement the smallest change** that applies the technique. Add a test in `tests/run` that exercises the
   cases where the optimization must not apply (the boundaries of its precondition), written from the
   technique's precondition, not copied from the benchmark.
5. **Gate.** `deno task gate`, then `deno task bench`. Keep the change only if the geometric mean is `faster`.
   Explain every benchmark reported `slower`: check with `deno task cdiff` whether its generated C changed; if
   it did not, say so. Otherwise revert the change in full, so that no code stays for a gain within noise.
6. **Log** every attempt, kept or reverted, in one comment on the issue that starts with `## Attempts` and
   holds a table, one row per attempt: hypothesis, source, verdict of the target, geometric mean, kept or
   reverted. Before the first attempt, read that comment if it exists; otherwise create it. After each
   attempt, edit it in place with `gh api -X PATCH repos/whtsht/tsac/issues/comments/<id> -f body=...`, adding
   a row and never removing one.

If two attempts based on the same assumption fail, write the assumption down in the `Attempts` comment and,
before a third attempt, check whether the cost it assumes really exists.

## Code review

Run the agents one at a time, in this order. Each stage reviews the commits of the work,
`$(git merge-base HEAD origin/main)..HEAD`, so commit the work before each run. Give each agent only what the
stage names, not your own reasoning. For an agent that takes a diff, save it with
`git diff <range> > out/review/diff.patch`.

1. **Smaller change.** Start `minimize-diff` with the path of the diff. Apply each diff that it reports to the
   working tree, and run `deno task test` and `deno task cdiff --base HEAD`. Keep the diff and commit it when
   the tests pass and `cdiff` lists no file other than `src/main.ts`. Otherwise discard it with
   `git restore .`. Start the agent again. Repeat until it reports nothing, or until it has run three times.
2. **Comments.** Start `remove-comments` with the path of the diff. Remove each comment that it reports, and
   make each code change that it names. Run `deno task gate`, and commit. Start the agent again. Repeat until
   it reports nothing, or until it has run three times.
3. **Regressions.** Start `check-regressions` with the range. Compile and run each program that it reports
   with tsac and with Deno. Drop a program whose difference does not reproduce, or that hits a deliberate
   difference from JavaScript (`tests/cast/`) or a feature that tsac rejects with a diagnostic. Run each
   remaining program with the compiler of the base revision, built in a `git worktree` under `out/`. Fix each
   program that the base compiler runs as Deno does, with a test for it, and start the agent again. Repeat
   until no program remains that the change caused. Post each program that the base compiler also runs wrongly
   as a new idea.
4. **Protected files.** List the changes to the protected files that CLAUDE.md names, the changes to the
   `// error:` / `// exit:` header of an existing test, and the removed tests:
   `git diff --name-status <base> -- <protected paths>`,
   `git diff --name-only --diff-filter=M -G '^// (error|exit):' <base> -- tests/run tests/throw tests/cast tests/reject`
   and `git diff --name-only --diff-filter=D <base> -- tests/run tests/throw tests/cast tests/reject`, where
   `<base>` is `$(git merge-base HEAD origin/main)`. When the list is empty, this stage ends. Otherwise save
   the issue with `gh issue view <n> > out/review/issue.md`, and start `judge-protected` with the path of the
   issue and the path of the diff. Restore each change that it judges not needed with
   `git checkout <base> -- <path>`, run `deno task gate`, and commit. When the gate fails, stop. Name each
   change that it judges needed, with its reason, in the `## Before merging` section of the description.

## Pull request

The owner reads every pull request. Write for a reviewer who has not seen the work. The issue explains the
background, so do not repeat it. Keep the text to at most 300 words, not counting tables and code.

```
Fixes #<n>[, #<m>]. <One to three sentences: what was wrong and what changes.>

## Changes
- `<path>`: <one line per change>

## Verification
<One sentence that explains the table.>
<A table, and the `cdiff` summary in one line.>

## Before merging
<Only what the owner must decide before merging, such as the order of merges and the changes to protected
files. Leave the section out when there is nothing.>
```

- For a bug, the table has one row per test: the path of the test, Deno's output, and tsac's output before and
  after the change. Name the test by its path; do not paste the program.
- For perf, the table is the `bench` table. Add the source of the technique, and one line for each reverted
  attempt with its reason.
- Put a closing keyword (`fixes`, `closes`, `resolves` and their other forms) only before the number of an
  issue that this pull request fixes. GitHub closes each issue named after such a keyword when the pull
  request is merged.
- Leave out that the gates passed, where or how the work was run, anything the diff or the commit messages
  already explain, and links to Claude sessions.
