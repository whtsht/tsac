---
name: tsac-review
description: Review a change to tsac by trying to write programs that it compiles wrongly. Use before opening a pull request.
---

# Reviewing a change to tsac

A finding counts only when a program shows it: tsac's compiled program and Deno disagree on stdout, exit code
or the kind of uncaught exception, or tsac crashes or wrongly rejects or accepts a program.

1. **Range.** The commits to review, by default `$(git merge-base HEAD origin/main)..HEAD`. Commit the work
   first.
2. **Delegate** to the `tsac-reviewer` subagent with only the range. Do not pass your own reasoning about the
   change, so that the review does not inherit it.
3. **Check each finding yourself**: compile and run its program with tsac and with Deno. Drop a finding that
   does not reproduce or that hits a deliberate difference from JavaScript (`tests/cast/`) or a feature tsac
   rejects with a diagnostic.
4. **Report** each finding with its program, Deno's output and tsac's output, one entry per root cause. Mark
   the findings that the compiler of the base revision also shows: the change did not cause them. Then list
   the assumptions the reviewer tested that held. When nothing is found, say that no counterexample was found,
   not that the change is correct. Do not fix anything; the caller decides what to do with the findings.
