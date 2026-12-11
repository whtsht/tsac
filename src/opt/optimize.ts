// Optimizations of the TIR between the checker and the emitter. They use facts that the sound type
// system and the whole program guarantee and that the C compiler cannot derive from the generated C.
// Inlining is repeated here, although the C compiler also performs it, so that later optimizations of
// the TIR see the bodies of the called functions. Other optimizations, such as constant folding, are
// left to the C compiler.

import { TProgram } from "../tir.ts";
import { devirtualize } from "./devirt.ts";
import { analyzeEscapes } from "./escape.ts";
import { inline } from "./inline.ts";
import { analyzeRanges } from "./range.ts";
import { exprsOf } from "./walk.ts";

export function optimize(prog: TProgram): void {
  devirtualize(exprsOf(prog));
  // Inlining uses the methods that devirtualization has found
  inline(prog);
  // Escape analysis sees the inlined bodies in their callers
  analyzeEscapes(prog);
  // Range analysis sees the arguments and returned values of the inlined bodies
  prog.ranges = analyzeRanges(prog);
}
