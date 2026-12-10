// Optimizations of the TIR between the checker and the emitter. They use facts that the sound type
// system and the whole program guarantee and that the C compiler cannot derive from the generated C.
// Other optimizations, such as inlining and constant folding, are left to the C compiler.

import { TProgram } from "../tir.ts";
import { devirtualize } from "./devirt.ts";
import { exprsOf } from "./walk.ts";

export function optimize(prog: TProgram): void {
  devirtualize(exprsOf(prog));
}
