// Records that the gates passed for the current state of the gated paths. Run by `deno task gate` after
// the checks and tests pass.

import { gatedTree, passFile, root } from "./tree.ts";

Deno.mkdirSync(root + "out/gate", { recursive: true });
const tree = await gatedTree();
Deno.writeTextFileSync(passFile(tree), new Date().toISOString() + "\n");
console.log("gate passed for tree " + tree);
