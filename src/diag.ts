// Compile-time diagnostics. tsac does not use exceptions; diagnostics are appended to an array.

export interface Diag {
  pos: number;
  message: string;
}

export function lineCol(src: string, pos: number): { line: number; col: number } {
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

export function formatDiag(file: string, src: string, d: Diag): string {
  const lc = lineCol(src, d.pos);
  return file + ":" + lc.line + ":" + lc.col + ": error: " + d.message;
}
