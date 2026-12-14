import { TProgram } from "../tir.ts";
import { devirtualize } from "./devirt.ts";
import { analyzeEscapes } from "./escape.ts";
import { inline } from "./inline.ts";
import { analyzeRanges } from "./range.ts";

export function optimize(prog: TProgram): void {
  devirtualize(prog);
  inline(prog);
  analyzeEscapes(prog);
  prog.ranges = analyzeRanges(prog);
}
