import { check } from "./checker.ts";
import { Diag, SourceFile } from "./diag.ts";
import { emitC } from "./emit.ts";
import { loadModules } from "./modules.ts";
import { optimize } from "./opt/optimize.ts";

// files holds the source files of the diagnostics; it is empty when the entry cannot be read
interface CompileResult {
  c: string | undefined;
  diags: Diag[];
  files: SourceFile[];
}

export function compileFile(entry: string): CompileResult {
  const diags: Diag[] = [];
  const modules = loadModules(entry, diags);
  const files: SourceFile[] = [];
  for (const m of modules) files.push(m.file);
  if (modules.length === 0 || diags.length > 0) return { c: undefined, diags: diags, files: files };
  const tprog = check(modules, diags);
  if (diags.length > 0) return { c: undefined, diags: diags, files: files };
  optimize(tprog);
  return { c: emitC(tprog), diags: diags, files: files };
}
