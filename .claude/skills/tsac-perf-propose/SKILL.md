---
name: tsac-perf-propose
description: Find what is worth making faster in tsac, prototype and measure each candidate, and draft one issue per candidate. Use to decide which performance work to propose. Use tsac-perf to implement an issue.
---

# Proposing performance work on tsac

This skill asks which changes are worth an issue. `tsac-perf` asks whether one change is fast enough to merge.
Prototypes stay under `out/` and are never committed.

1. **Find gaps.** Run each AWFY benchmark with tsac and with Deno (`benchmarks/awfy/harness.ts`), and pick the
   benchmarks on which tsac is slower.
2. **Locate the costs.** Profile the picked benchmarks with callgrind, and also a program outside AWFY, such
   as tsac built by tsac (`deno run -A src/main.ts src/main.ts -o out/tsac`) compiling `src/main.ts`. Group
   the hot functions by the mechanism that costs, such as function calls, allocation or the creation of
   strings, not by function. Use callgrind only to find where time goes, never to measure a gain.
3. **Find the technique** that removes each cost in prior work, as in step 3 of `tsac-perf`.
4. **Prototype** each candidate by changing the compiler or the runtime in a `git worktree` under `out/`. Each
   prototype holds one change. Check that the programs compiled by the prototype print the same output as
   before.
5. **Measure.** Measure a gain on AWFY with `deno task bench` in the worktree. Measure a gain on another
   program by running it before and after the change alternately, and report the spread of the runs with the
   result. A difference within the spread is no gain.
6. **Draft** an issue for each candidate with `tsac-issue`, which decides with `tsac-issue-worth` whether to
   post it.
7. **Report** to the owner the posted issues, and each candidate that was not posted, with its reasons.
