---
name: tsac-perf
description: Make the C code that tsac generates faster, measured on the AWFY benchmarks. Use for any performance task, such as an issue that asks to speed up a benchmark or a kind of program.
---

# Performance work on tsac

One change, one measurement, then keep or revert. Never claim a gain from reading code.

1. **Target.** Name the benchmark (or the kind of program) to speed up and the time it spends now. If an issue
   gives the target, use it.
2. **Locate the cost.** Compile the benchmark (`deno task bench` leaves binaries in `out/bench/`, or compile
   `benchmarks/awfy/harness.ts` yourself) and find the hot functions with
   `valgrind --tool=callgrind <binary> <Benchmark> 1 <inner>` and `callgrind_annotate`. Read their C with
   `--emit-c`. Use callgrind only to find where time goes, never to measure a gain.
3. **Find the technique in prior work.** Search existing language implementations (V8, SpiderMonkey,
   JavaScriptCore, QuickJS, Hermes, GraalJS, AssemblyScript, compilers of statically typed languages) and
   published papers for the technique that removes this cost. Record the source: project and file, or paper
   and section. If you find no source, stop and ask the owner in the issue before you implement.
4. **Hypothesis.** Write one sentence: which mechanism, in which generated C function, costs what, and how the
   technique removes it.
5. **Implement the smallest change** that applies the technique. Add a test in `tests/run` that exercises the
   cases where the optimization must not apply (the boundaries of its precondition), written from the
   technique's precondition, not copied from the benchmark.
6. **Gate.** `deno task gate`, then `deno task bench`. Keep the change only if the geometric mean is `faster`.
   Explain every benchmark reported `slower`: check with `deno task cdiff` whether its generated C changed; if
   it did not, say so. Otherwise revert the change in full, so that no code stays for a gain within noise.
7. **Log** every attempt, kept or reverted, in one comment on the issue that starts with `## Attempts` and
   holds a table, one row per attempt: hypothesis, source, verdict of the target, geometric mean, kept or
   reverted. Before the first attempt, read that comment if it exists; otherwise create it. After each
   attempt, edit it in place with `gh api -X PATCH repos/whtsht/tsac/issues/comments/<id> -f body=...`, adding
   a row and never removing one. Keep the rest of the issue for discussion.
8. **Review.** Run the `tsac-review` skill on the change, and fix what it proves the change caused, with the
   `tsac-bugfix` skill.
9. **Pull request** per `CLAUDE.md`. Verification: the `bench` table with a sentence before it, the `cdiff`
   summary, the source of the technique, and one line for each reverted attempt with its reason.

If two attempts based on the same assumption fail, write the assumption down in the `Attempts` comment and,
before a third attempt, check whether the cost it assumes really exists.
