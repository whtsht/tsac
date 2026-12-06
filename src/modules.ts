// Modules: loading the files that a program imports, and the order in which JavaScript evaluates them.

import { Program } from "./ast.ts";
import { Diag, SourceFile } from "./diag.ts";
import { parse } from "./parser.ts";
import { readTextFile } from "./sys.ts";

export interface Module {
  file: SourceFile;
  prog: Program;
  // For each import declaration, the index of the imported module in the module list; -1 when the
  // module could not be loaded (the error is reported)
  deps: number[];
}

// The directory part of a path including its final "/"; "" for a path without "/"
function dirName(path: string): string {
  let i = path.length;
  while (i > 0 && path.charCodeAt(i - 1) !== 47) i -= 1;
  return path.slice(0, i);
}

function withoutLast(items: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < items.length - 1; i++) {
    const s = items[i];
    if (s !== undefined) out.push(s);
  }
  return out;
}

// Resolves spec against the directory of the file at path importer and removes the "." and ".."
// segments, as URL resolution does (Deno identifies a module by its file URL). Two specifiers that
// name the same file through the same directories resolve to the same path.
export function resolveModulePath(importer: string, spec: string): string {
  const path = dirName(importer) + spec;
  const absolute = path.startsWith("/");
  let segs: string[] = [];
  let start = 0;
  for (let i = 0; i <= path.length; i++) {
    if (i < path.length && path.charCodeAt(i) !== 47) continue;
    const seg = path.slice(start, i);
    start = i + 1;
    if (seg === "" || seg === ".") continue;
    const last = segs[segs.length - 1];
    if (seg === ".." && last !== undefined && last !== "..") segs = withoutLast(segs);
    else if (seg !== ".." || !absolute) segs.push(seg);
  }
  return (absolute ? "/" : "") + segs.join("/");
}

function isRelativeTsPath(spec: string): boolean {
  return (spec.startsWith("./") || spec.startsWith("../")) && spec.length > 3 &&
    spec.slice(spec.length - 3) === ".ts";
}

// Loads the file at path entry and the files that it imports, directly or indirectly. The entry is
// module 0. Returns no modules when the entry cannot be read. A module that cannot be read is reported
// at the import declaration that names it.
export function loadModules(entry: string, diags: Diag[]): Module[] {
  const text = readTextFile(entry);
  if (text === undefined) return [];
  const modules: Module[] = [];
  const index = new Map<string, number>();
  const entryPath = resolveModulePath("", entry);
  modules.push({ file: { path: entryPath, text: text, base: 0 }, prog: parse(text, 0, diags), deps: [] });
  index.set(entryPath, 0);
  let nextBase = text.length + 1;
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    if (m === undefined) break;
    for (const d of m.prog.imports) {
      if (!isRelativeTsPath(d.from)) {
        diags.push({
          pos: d.fromPos,
          message: "module specifiers must start with './' or '../' and end with '.ts' (got '" + d.from +
            "')",
        });
        m.deps.push(-1);
        continue;
      }
      const path = resolveModulePath(m.file.path, d.from);
      const known = index.get(path);
      if (known !== undefined) {
        m.deps.push(known);
        continue;
      }
      const src = readTextFile(path);
      if (src === undefined) {
        diags.push({ pos: d.fromPos, message: "Cannot find module '" + d.from + "'." });
        m.deps.push(-1);
        continue;
      }
      index.set(path, modules.length);
      m.deps.push(modules.length);
      modules.push({
        file: { path: path, text: src, base: nextBase },
        prog: parse(src, nextBase, diags),
        deps: [],
      });
      nextBase += src.length + 1;
    }
  }
  return modules;
}

// The order in which JavaScript evaluates the modules (ECMAScript InnerModuleEvaluation, starting at
// the entry): a module is evaluated after the modules that it imports, in the order of its import
// declarations, skipping modules whose evaluation has already started (in an import cycle, a module
// can therefore be evaluated before a module it imports). kept[i][j] tells whether import declaration
// j of module i takes part; modules that are not reached are not evaluated.
export function evaluationOrder(modules: Module[], kept: boolean[][]): number[] {
  const order: number[] = [];
  visit(modules, kept, 0, new Map(), order);
  return order;
}

function visit(
  modules: Module[],
  kept: boolean[][],
  i: number,
  started: Map<number, boolean>,
  order: number[],
): void {
  started.set(i, true);
  const m = modules[i];
  const k = kept[i];
  if (m === undefined || k === undefined) return;
  for (let j = 0; j < m.deps.length; j++) {
    const d = m.deps[j];
    if (d === undefined || d < 0 || k[j] !== true || started.has(d)) continue;
    visit(modules, kept, d, started, order);
  }
  order.push(i);
}
