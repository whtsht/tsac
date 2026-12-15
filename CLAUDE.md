# zelk

A compiler from a subset of TypeScript to C, written in TypeScript and run by Deno. It compiles itself.
Pipeline: `src/lexer.ts` → `src/parser.ts` → `src/checker/` → `src/tir.ts` → `src/opt/` → `src/emit.ts`; the C
runtime is in `runtime/` and links with Boehm GC (`-lgc`). `runtime/quickjs/` is the QuickJS git submodule,
from which `libregexp` and `libunicode` are linked; `runtime/regexp.c` wraps them, and `src/prelude/regexp.ts`
implements `RegExp`.

## Setup

Deno 2, a C compiler (`cc`), `libgc-dev`, `clang-format`, `lld` for `deno task bench`, and `valgrind` for
profiling.

QuickJS is a git submodule: clone with `--recurse-submodules` or run `git submodule update --init`. To update
it, check out the new commit in `runtime/quickjs`, commit the changed gitlink and run `deno task gate`.

## Commands

| command                              | what it checks                                                                 |
| ------------------------------------ | ------------------------------------------------------------------------------ |
| `deno task check`                    | fmt, lint, type check, clang-format of `runtime/`                              |
| `deno task gate`                     | `check` and `test`                                                             |
| `deno task test`                     | unit tests, e2e tests (Deno's output is the expected output), self-hosting     |
| `deno task cdiff [--base <rev>]`     | which files' generated C differs from the base revision; diffs in `out/cdiff/` |
| `deno task bench [--base <rev>]`     | AWFY benchmarks, base vs working tree; table and `out/bench/result.json`       |
| `deno task protected [--base <rev>]` | changes from the base that need the owner's approval, one per line             |

The base revision defaults to the merge base of HEAD and `origin/main`.

## Gates

Every change: `deno task gate` passes.

| change           | additional gate                                                                                                 |
| ---------------- | --------------------------------------------------------------------------------------------------------------- |
| refactoring      | `deno task cdiff` reports 0 files                                                                               |
| performance      | `deno task bench`: geometric mean verdict `faster`; every benchmark reported `slower` is explained to the owner |
| feature, bug fix | a new test in `tests/run`, `tests/throw`, `tests/cast` or `tests/reject` that fails before the change           |

## Rules

- Base optimizations and design changes on existing language implementations or published work, and name the
  source to the owner. An approach without a source needs the owner's approval first.
- Add no code that the change does not need. Revert an optimization whose gain is within noise.
- `tests/protected.ts` defines the changes that need the owner's approval. Do not stop to ask for that
  approval. Run `deno task protected` before you open a pull request, or before the final report when there is
  no pull request, and put every line that it prints with its reason in the pull request description or the
  report. The owner approves these changes by merging. A change that it does not print needs no approval.
- Write all text in English: commit messages, comments and documents.
- Commit messages: one imperative line that says what the commit does, then a blank line and the
  `Co-Authored-By` line of the Claude model that wrote the commit, with no other body. Make each commit one
  change that the first line describes.
