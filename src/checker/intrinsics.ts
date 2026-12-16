import { tokenize, tokenKey } from "../lexer.ts";
import { FuncDecl } from "../ast.ts";
import { Diag } from "../diag.ts";
import { FuncSym, TIntrinsic } from "../tir.ts";
import { NUMBER, ObjType, STRING, typeEquals } from "../types.ts";
import { Cx, report } from "./context.ts";
import { layoutOf } from "./resolve.ts";

interface IntrinsicDef {
  name: string;
  source: string;
  fn: string;
}

const INTRINSICS: IntrinsicDef[] = [
  {
    name: "numberFromString",
    source: "function numberFromString(text: string): number { return Number(text); }",
    fn: "zelk_sys_number_from_string",
  },
  {
    name: "readTextFile",
    source: "function readTextFile(path: string): string | undefined {" +
      " try { return Deno.readTextFileSync(path); } catch { return undefined; } }",
    fn: "zelk_sys_read_text_file",
  },
  {
    name: "writeTextFile",
    source: "function writeTextFile(path: string, text: string): boolean {" +
      " try { Deno.writeTextFileSync(path, text); return true; } catch { return false; } }",
    fn: "zelk_sys_write_text_file",
  },
  {
    name: "args",
    source: "function args(): string[] { return Deno.args.slice(); }",
    fn: "zelk_sys_args",
  },
  {
    name: "printErr",
    source: "function printErr(text: string): void { console.error(text); }",
    fn: "zelk_sys_print_err",
  },
  {
    name: "write",
    source: "function write(text: string): void { Deno.stdout.writeSync(new TextEncoder().encode(text)); }",
    fn: "zelk_sys_write",
  },
  {
    name: "nowMicros",
    source: "function nowMicros(): number { return performance.now() * 1000; }",
    fn: "zelk_sys_now_micros",
  },
  {
    name: "exit",
    source: "function exit(code: number): void { Deno.exit(code); }",
    fn: "zelk_sys_exit",
  },
  {
    name: "runCommand",
    source: "function runCommand(cmd: string, cmdArgs: string[]): CommandResult {" +
      " const out = new Deno.Command(cmd, { args: cmdArgs }).outputSync();" +
      " const dec = new TextDecoder();" +
      " return { code: out.code, stdout: dec.decode(out.stdout), stderr: dec.decode(out.stderr), }; }",
    fn: "",
  },
  {
    name: "regexpCompile",
    source: "function regexpCompile(source: string, flags: string): string {" +
      ' new RegExp(source, flags); return flags + "/" + source; }',
    fn: "zelk_regexp_compile",
  },
  {
    name: "regexpExec",
    source: "function regexpExec(code: string, input: string, index: number): number[] {" +
      ' const slash = code.indexOf("/"); const flags = code.slice(0, slash);' +
      ' const extra = (flags.includes("d") ? "" : "d") +' +
      ' (flags.includes("g") || flags.includes("y") ? "" : "g");' +
      " const re = new RegExp(code.slice(slash + 1), flags + extra); re.lastIndex = index;" +
      " const m = re.exec(input); const out: number[] = [];" +
      " if (m === null || m.indices === undefined) return out;" +
      " for (const group of m.indices) {" +
      " out.push(group === undefined ? -1 : group[0], group === undefined ? -1 : group[1]); }" +
      " return out; }",
    fn: "zelk_regexp_exec",
  },
  {
    name: "registerNativeError",
    source: "function registerNativeError(_make: (name: string, message: string) => Error): void {}",
    fn: "zelk_register_native_error",
  },
  {
    name: "currentDirectory",
    source: "function currentDirectory(): string { return Deno.cwd(); }",
    fn: "zelk_sys_current_directory",
  },
  {
    name: "dirOfModule",
    source: 'function dirOfModule(): string { return new URL(".", import.meta.url).pathname; }',
    fn: "",
  },
];

function findIntrinsic(name: string): IntrinsicDef | undefined {
  for (const d of INTRINSICS) {
    if (d.name === name) return d;
  }
  return undefined;
}

function sameKeys(keys: string[], source: string): boolean {
  const diags: Diag[] = [];
  const toks = tokenize(source, diags);
  if (diags.length > 0 || toks.length - 1 !== keys.length) return false;
  for (let i = 0; i < keys.length; i++) {
    const t = toks[i];
    if (t === undefined || tokenKey(t) !== keys[i]) return false;
  }
  return true;
}

function isCommandResult(o: ObjType): boolean {
  if (o.props.length !== 3) return false;
  for (const p of o.props) {
    if (p.name === "code" ? !typeEquals(p.type, NUMBER) : p.name !== "stdout" && p.name !== "stderr") {
      return false;
    }
    if (p.name !== "code" && !typeEquals(p.type, STRING)) return false;
  }
  return true;
}

export function checkIntrinsic(
  cx: Cx,
  f: FuncDecl,
  keys: string[],
  fn: FuncSym,
  dir: string,
): TIntrinsic | undefined {
  const def = findIntrinsic(f.name);
  if (def === undefined) {
    const names: string[] = [];
    for (const d of INTRINSICS) names.push(d.name);
    report(cx, f.pos, "'" + f.name + "' is not an intrinsic function (they are " + names.join(", ") + ")");
    return undefined;
  }
  if (!sameKeys(keys, def.source)) {
    report(
      cx,
      f.pos,
      "the declaration of the intrinsic function '" + f.name +
        "' differs from the one zelk implements: " + def.source,
    );
    return undefined;
  }
  if (def.name === "dirOfModule") return { k: "string", value: dir };
  if (def.name === "runCommand") {
    const m = fn.ret === undefined || fn.ret.length !== 1 ? undefined : fn.ret[0];
    if (m === undefined || m.k !== "obj" || !isCommandResult(m.obj)) {
      report(
        cx,
        f.pos,
        "the intrinsic function 'runCommand' requires CommandResult to be " +
          "{ code: number; stdout: string; stderr: string }",
      );
      return undefined;
    }
    return { k: "command", layout: layoutOf(cx, m.obj) };
  }
  return { k: "runtime", fn: def.fn };
}
