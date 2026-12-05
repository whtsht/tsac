// Compiles TypeScript source text to C source text.

import { check } from "./checker.ts";
import { Diag } from "./diag.ts";
import { emitC } from "./emit.ts";
import { parse } from "./parser.ts";

export interface CompileResult {
  c: string | undefined;
  diags: Diag[];
}

export function compileToC(src: string): CompileResult {
  const diags: Diag[] = [];
  const prog = parse(src, diags);
  if (diags.length > 0) return { c: undefined, diags: diags };
  const tprog = check(prog.body, diags);
  if (diags.length > 0) return { c: undefined, diags: diags };
  return { c: emitC(tprog), diags: diags };
}
