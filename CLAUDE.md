# tsac

A compiler from a subset of TypeScript to C, written in TypeScript and run by Deno. It compiles itself.
Pipeline: `src/lexer.ts` → `src/parser.ts` → `src/checker/` → `src/tir.ts` → `src/opt/` → `src/emit.ts`; the C
runtime is in `runtime/` and links with Boehm GC (`-lgc`).

## Setup

Deno 2, a C compiler (`cc`), `libgc-dev`, `clang-format`, `lld` for `deno task bench`, and `valgrind` for
profiling in the `survey-perf` agent and the `impl` skill.

## Commands

| command                          | what it checks                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------ |
| `deno task check`                | fmt, lint, type check, clang-format of `runtime/`                              |
| `deno task gate`                 | `check` and `test`; records the pass that the Stop hook requires               |
| `deno task test`                 | unit tests, e2e tests (Deno's output is the expected output), self-hosting     |
| `deno task cdiff [--base <rev>]` | which files' generated C differs from the base revision; diffs in `out/cdiff/` |
| `deno task bench [--base <rev>]` | AWFY benchmarks, base vs working tree; table and `out/bench/result.json`       |

The base revision defaults to the merge base of HEAD and `origin/main`.

## Gates

Every change: `deno task gate` passes.

| change           | additional gate                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| refactoring      | `deno task cdiff` reports 0 files                                                                            |
| performance      | `deno task bench`: geometric mean verdict `faster`; every benchmark reported `slower` is explained in the PR |
| feature, bug fix | a new test in `tests/run`, `tests/throw`, `tests/cast` or `tests/reject` that fails before the change        |

## Workflow

Tasks come from GitHub issues. An issue with the `idea` label records a problem or a change noticed during
other work. Use the skills in `.claude/skills/`: `propose` to investigate an idea and rewrite it into an
issue, and `impl` to implement an issue and open a pull request. The hooks in `.claude/settings.json` deny
force pushes, pushes to `main`, hard resets and merges, and keep Claude from finishing before `deno task gate`
passes.

## Pull requests

The Pull request section of the `impl` skill gives the format of a pull request description.

## Rules

- Base optimizations and design changes on existing language implementations or published work, and name the
  source in the PR. An approach without a source needs the owner's approval first.
- Add no code that the change does not need. Revert an optimization whose gain is within noise.
- The protected files are `benchmarks/awfy/`, `benchmarks/bench.ts`, `tests/common.ts`, `tests/runner.ts`,
  `tests/selfhost.ts`, `tests/cdiff.ts`, `tests/unit/hooks_test.ts`, `.claude/hooks/`, `.claude/settings.json`
  and `deno.json`. A change to a protected file, a change to the `// error:` / `// exit:` header of an
  existing test, and the removal of an existing test stay in a pull request only when the review of the `impl`
  skill judges them needed.
- Work on a branch and open a pull request to `main`. Never merge it; the owner merges.
- Write all text in English: commit messages, PR titles and descriptions, comments and documents.
- Commit messages: one imperative line that says what the commit does, then a blank line and the
  `Co-Authored-By` line of the Claude model that wrote the commit, with no other body. Make each commit one
  change that the first line describes.
- Change files with the Edit and Write tools, not with shell commands such as `sed -i`, `python3` or a
  redirection, so that each change shows as the text it replaces and the text it adds.
