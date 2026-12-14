export interface Diag {
  pos: number;
  message: string;
}

export interface SourceFile {
  path: string;
  text: string;
  base: number;
}

function lineCol(src: string, pos: number): { line: number; col: number } {
  let line = 1;
  let col = 1;
  let i = 0;
  while (i < pos && i < src.length) {
    if (src.charCodeAt(i) === 10) {
      line += 1;
      col = 1;
    } else {
      col += 1;
    }
    i += 1;
  }
  return { line: line, col: col };
}

export function formatDiag(files: SourceFile[], d: Diag): string {
  for (const f of files) {
    if (d.pos >= f.base && d.pos <= f.base + f.text.length) {
      const lc = lineCol(f.text, d.pos - f.base);
      return f.path + ":" + lc.line + ":" + lc.col + ": error: " + d.message;
    }
  }
  return "error: " + d.message;
}
