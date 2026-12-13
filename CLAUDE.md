# tsac

A compiler from a subset of TypeScript to C, written in TypeScript and run by Deno. It compiles itself.
Pipeline: `src/lexer.ts` → `src/parser.ts` → `src/checker/` → `src/tir.ts` → `src/opt/` → `src/emit.ts`; the C
runtime is in `runtime/` and links with Boehm GC (`-lgc`).

## Setup

Deno 2, a C compiler (`cc`), `libgc-dev`, `clang-format`, `lld` for `deno task bench`, and `valgrind` for the
`tsac-perf` skill.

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

Tasks come from GitHub issues. Use the skills in `.claude/skills/`: `tsac-perf-propose` to find performance
work and draft issues for it, `tsac-perf` to implement a performance issue, `tsac-bugfix` for bugs,
`tsac-issue` to file a bug or a performance change as an issue, and `tsac-review` before every pull request.
The hooks in `.claude/settings.json` enforce these rules: they stop changes to protected files and to `main`
that the owner has not approved, and they keep Claude from finishing before `deno task gate` passes.

## Pull requests

The owner reads every PR. Write for a reviewer who has not seen the work:

- Open with one to three sentences: what changes and why.
- `## Changes`: one line per change.
- `## Verification`: what a reviewer needs to judge the change. For each result, say what was compared, what
  outcome would show that the change works, and what came out. Explain a table in a sentence before it.
- Leave out that the gates passed, where or how the work was run, anything the diff or the commit messages
  already explain, and links to Claude sessions.

## Rules

- Base optimizations and design changes on existing language implementations or published work, and name the
  source in the PR. An approach without a source needs the owner's approval first.
- Add no code that the change does not need. Revert an optimization whose gain is within noise.
- Do not edit `benchmarks/awfy/`, `tests/common.ts`, `tests/runner.ts`, `tests/selfhost.ts`, `tests/cdiff.ts`,
  `benchmarks/bench.ts`, `.claude/hooks/`, `.claude/settings.json`, or the `// error:` / `// exit:` header of
  an existing test, unless the task is to change them.
- Work on a branch and open a pull request to `main`. Never merge it; the owner merges.
- Write all text in English: commit messages, PR titles and descriptions, comments and documents.
- Commit messages: one imperative line that says what the commit does, with no body. Make each commit one
  change that this line describes.
