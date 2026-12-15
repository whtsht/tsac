import { ImportName, Program } from "./ast.ts";
import { Diag, SourceFile } from "./diag.ts";
import { parse } from "./parser.ts";
import { currentDirectory, dirOfModule, readTextFile } from "./sys.ts";

// The specifier of the import that the loader adds for the names of src/prelude/regexp.ts that a module uses.
const PRELUDE_FROM = "zelk:prelude";

export interface Module {
  file: SourceFile;
  prog: Program;
  deps: number[];
  dir: string;
}

function dirName(path: string): string {
  let i = path.length;
  while (i > 0 && path.charCodeAt(i - 1) !== 47) i -= 1;
  return path.slice(0, i);
}

export function resolveModulePath(importer: string, spec: string): string {
  const path = dirName(importer) + spec;
  const absolute = path.startsWith("/");
  const segs: string[] = [];
  let start = 0;
  for (let i = 0; i <= path.length; i++) {
    if (i < path.length && path.charCodeAt(i) !== 47) continue;
    const seg = path.slice(start, i);
    start = i + 1;
    if (seg === "" || seg === ".") continue;
    const last = segs[segs.length - 1];
    if (seg === ".." && last !== undefined && last !== "..") segs.pop();
    else if (seg !== ".." || !absolute) segs.push(seg);
  }
  return (absolute ? "/" : "") + segs.join("/");
}

const HEX_DIGITS = "0123456789ABCDEF";

function percentEncodeByte(b: number): string {
  return "%" + HEX_DIGITS.charAt(Math.floor(b / 16)) + HEX_DIGITS.charAt(b % 16);
}

export function urlPath(path: string): string {
  let out = "";
  for (let i = 0; i < path.length; i++) {
    let c = path.charCodeAt(i);
    const d = path.charCodeAt(i + 1);
    if (c >= 0xd800 && c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) {
      c = 0x10000 + (c - 0xd800) * 0x400 + (d - 0xdc00);
      i += 1;
    } else if (c >= 0xd800 && c <= 0xdfff) {
      c = 0xfffd;
    }
    if (c < 0x80) {
      const ch = path.charAt(i);
      if (c <= 0x20 || c === 0x7f || '"#%<>?\\`{}'.includes(ch)) out += percentEncodeByte(c);
      else out += ch;
    } else if (c < 0x800) {
      out += percentEncodeByte(0xc0 + Math.floor(c / 0x40)) + percentEncodeByte(0x80 + c % 0x40);
    } else if (c < 0x10000) {
      out += percentEncodeByte(0xe0 + Math.floor(c / 0x1000)) +
        percentEncodeByte(0x80 + Math.floor(c / 0x40) % 0x40) + percentEncodeByte(0x80 + c % 0x40);
    } else {
      out += percentEncodeByte(0xf0 + Math.floor(c / 0x40000)) +
        percentEncodeByte(0x80 + Math.floor(c / 0x1000) % 0x40) +
        percentEncodeByte(0x80 + Math.floor(c / 0x40) % 0x40) + percentEncodeByte(0x80 + c % 0x40);
    }
  }
  return out;
}

function preludePath(): string {
  return resolveModulePath(dirOfModule(), "prelude/regexp.ts");
}

// Parses a module, and adds the import of the names of the prelude that it uses.
function parseModule(src: string, base: number, path: string, diags: Diag[]): Program {
  const prog = parse(src, base, diags);
  if (prog.prelude.length === 0 || path === preludePath()) return prog;
  const names: ImportName[] = [];
  for (const n of prog.prelude) names.push({ name: n, pos: base });
  prog.imports.push({
    names: names,
    namespace: undefined,
    from: PRELUDE_FROM,
    fromPos: base,
    typeOnly: false,
    reexport: false,
  });
  return prog;
}

export function loadModules(entry: string, diags: Diag[]): Module[] {
  const text = readTextFile(entry);
  if (text === undefined) return [];
  const modules: Module[] = [];
  const index = new Map<string, number>();
  const entryPath = resolveModulePath("", entry);
  const root = entryPath.startsWith("/") ? "" : currentDirectory() + "/";
  modules.push({
    file: { path: entryPath, text: text, base: 0 },
    prog: parseModule(text, 0, entryPath, diags),
    deps: [],
    dir: urlPath(dirName(resolveModulePath(root, entryPath))),
  });
  index.set(entryPath, 0);
  let nextBase = text.length + 1;
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    if (m === undefined) break;
    for (const d of m.prog.imports) {
      const fromPrelude = d.from === PRELUDE_FROM;
      if (!fromPrelude && !d.from.startsWith("./") && !d.from.startsWith("../")) {
        diags.push({
          pos: d.fromPos,
          message: "module specifiers must start with './' or '../' (got '" + d.from + "')",
        });
        m.deps.push(-1);
        continue;
      }
      // TypeScript's "bundler" module resolution: ./x is ./x.ts, else ./x/index.ts.
      const base = fromPrelude ? preludePath() : resolveModulePath(m.file.path, d.from);
      const candidates = fromPrelude || d.from.slice(d.from.length - 3) === ".ts"
        ? [base]
        : [base + ".ts", base + "/index.ts"];
      let found = -1;
      for (const path of candidates) {
        found = index.get(path) ?? -1;
        if (found >= 0) break;
        const src = readTextFile(path);
        if (src === undefined) continue;
        found = modules.length;
        index.set(path, found);
        modules.push({
          file: { path: path, text: src, base: nextBase },
          prog: parseModule(src, nextBase, path, diags),
          deps: [],
          dir: urlPath(dirName(resolveModulePath(root, path))),
        });
        nextBase += src.length + 1;
        break;
      }
      if (found < 0) diags.push({ pos: d.fromPos, message: "Cannot find module '" + d.from + "'." });
      m.deps.push(found);
    }
  }
  return modules;
}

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
