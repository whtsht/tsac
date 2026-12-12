---
name: tsac-bugfix
description: Fix a bug in tsac, where a compiled program behaves differently from Deno, the compiler crashes, or it rejects or accepts a program wrongly. Use for bug reports and for findings of tsac-review.
---

# Fixing a bug in tsac

Every line of the fix traces to a reproduced failure.

1. **Reproduce.** Write the smallest TypeScript program that shows the bug. Compile it
   (`deno run -A src/main.ts bug.ts -o out/bug`), run it, and run it with `deno run -A bug.ts`. Record both
   outputs and exit codes.
2. **Is it a bug?** It is not when tsac differs from JavaScript on purpose: a failed `as` check or a covariant
   generic argument check (see `tests/cast/`), or a feature tsac rejects with a diagnostic. Then stop and
   report that to the owner instead of changing behavior.
3. **Failing test first.** Add the program as a test in `tests/run`, `tests/throw`, `tests/cast` or
   `tests/reject` (see the header of `tests/runner.ts` for which). Confirm that it fails, and commit it alone
   before the fix.
4. **Root cause.** Find the first stage that goes wrong: parser, checker, TIR, optimizer or emitter output, or
   runtime. Compare the generated C (`--emit-c`) with what the program needs. Fix it there, not where the
   symptom shows. A guard that hides the symptom is not a fix.
5. **Fix** with the smallest change. Then `deno task gate`; the new test passes and no other test fails.
6. **Reach.** `deno task cdiff` lists which programs the fix changes. Check that each listed change is
   explained by the fix.
7. **Review.** Run the `tsac-review` skill on the fix, and fix what it proves the fix caused.
8. **Pull request** per `CLAUDE.md`, with the failing test commit before the fix commit. Verification: the
   program, Deno's output, tsac's output before and after, and the `cdiff` summary.
