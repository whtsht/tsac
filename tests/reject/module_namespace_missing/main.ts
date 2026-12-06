// error: Property 'hidden' does not exist on type 'typeof import("./m.ts")'.
import * as m from "./m.ts";

console.log(m.shown(), m.hidden());
