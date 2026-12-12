// Stop hook: keeps Claude working while the gated paths differ from the base revision and
// `deno task gate` has not passed for their current state.

import { gatedChanged, gatedTree, passFile } from "./tree.ts";

const input = JSON.parse(await new Response(Deno.stdin.readable).text());
if (input.stop_hook_active === true) Deno.exit(0);
if (!(await gatedChanged())) Deno.exit(0);
try {
  Deno.statSync(passFile(await gatedTree()));
} catch {
  console.log(JSON.stringify({
    decision: "block",
    reason: "src/, runtime/, tests/ or benchmarks/ changed since the last passing `deno task gate`. " +
      "Run `deno task gate` and fix what fails before finishing.",
  }));
}
